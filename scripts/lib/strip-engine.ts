import { access, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  ALL_STRIP_AND_SETUP_SCRIPTS,
  SETUP_CLEANUP_PATHS,
  STRIP_MANIFESTS,
  type StripModule,
} from "./strip-manifest";

export type { StripModule } from "./strip-manifest";

export interface StripModuleOptions {
  keepScripts?: boolean;
  dryRun?: boolean;
}

export interface StripResult {
  module: StripModule;
  deletedPaths: string[];
  modifiedFiles: string[];
  removedScripts: string[];
  cleanedUpScriptsDir: boolean;
}

export interface MarkerOccurrence {
  line: number;
  module: StripModule;
  kind: MarkerKind;
  syntax: MarkerSyntax;
}

type MarkerKind = "start" | "fallback" | "end";
type MarkerSyntax = "ts" | "jsx";

interface ParsedMarker {
  module: StripModule;
  kind: MarkerKind;
  syntax: MarkerSyntax;
}

interface ActiveBlock {
  module: StripModule;
  syntax: MarkerSyntax;
  startLine: number;
  inFallback: boolean;
}

interface PackageJsonShape {
  name?: string;
  scripts?: Record<string, string>;
  [key: string]: unknown;
}

const TS_MARKER_RE = /^\s*\/\/\s*@strip:(tenant|rbac):(start|fallback|end)\s*$/;
const JSX_MARKER_RE =
  /^\s*\{\/\*\s*@strip:(tenant|rbac):(start|fallback|end)\s*\*\/\}\s*$/;
const CANDIDATE_TS_MARKER_RE = /^\s*\/\/\s*@strip\b/;
const CANDIDATE_JSX_MARKER_RE = /^\s*\{\/\*\s*@strip\b/;

const SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  ".next",
  "drizzle",
  "docs",
  ".superpowers",
  "out",
  "build",
  "dist",
  "coverage",
  "scripts",
]);

const SKIP_REL_PREFIXES = ["tests/scripts"];

const PROCESSABLE_EXTENSIONS = new Set([
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".mts",
  ".cts",
]);

function formatLocation(
  filePath: string | undefined,
  lineNumber: number,
): string {
  return `${filePath ?? "<input>"}:${lineNumber}`;
}

function parseMarkerLine(
  line: string,
  lineNumber: number,
  filePath?: string,
): ParsedMarker | null {
  const tsMatch = line.match(TS_MARKER_RE);
  if (tsMatch) {
    return {
      syntax: "ts",
      module: tsMatch[1] as StripModule,
      kind: tsMatch[2] as MarkerKind,
    };
  }

  const jsxMatch = line.match(JSX_MARKER_RE);
  if (jsxMatch) {
    return {
      syntax: "jsx",
      module: jsxMatch[1] as StripModule,
      kind: jsxMatch[2] as MarkerKind,
    };
  }

  if (CANDIDATE_TS_MARKER_RE.test(line) || CANDIDATE_JSX_MARKER_RE.test(line)) {
    throw new Error(
      `${formatLocation(filePath, lineNumber)}: Malformed @strip marker: ${line.trim()}`,
    );
  }

  return null;
}

/**
 * Validates all @strip markers in a source file without modifying content.
 * Rejects nested blocks, orphan fallback/end markers, duplicate fallbacks,
 * mismatched module/syntax tags, and unclosed start markers.
 */
export function validateMarkers(content: string, filePath?: string): void {
  const lines = content.split(/\r?\n/);
  let active: ActiveBlock | null = null;

  for (let index = 0; index < lines.length; index++) {
    const lineNumber = index + 1;
    const marker = parseMarkerLine(lines[index] ?? "", lineNumber, filePath);
    if (!marker) {
      continue;
    }

    const loc = formatLocation(filePath, lineNumber);

    if (marker.kind === "start") {
      if (active !== null) {
        throw new Error(
          `${loc}: Nested @strip:${marker.module}:start is not allowed (already inside @strip:${active.module}:start opened at line ${active.startLine})`,
        );
      }
      active = {
        module: marker.module,
        syntax: marker.syntax,
        startLine: lineNumber,
        inFallback: false,
      };
      continue;
    }

    if (active === null) {
      throw new Error(
        `${loc}: Orphan @strip:${marker.module}:${marker.kind} without matching start`,
      );
    }

    if (active.module !== marker.module) {
      throw new Error(
        `${loc}: Mismatched @strip:${marker.module}:${marker.kind} inside @strip:${active.module}:start (opened at line ${active.startLine})`,
      );
    }

    if (active.syntax !== marker.syntax) {
      const expected = active.syntax === "jsx" ? "{/* ... */}" : "// ...";
      throw new Error(
        `${loc}: Mismatched comment syntax on @strip:${marker.module}:${marker.kind} (expected ${expected} matching start at line ${active.startLine})`,
      );
    }

    if (marker.kind === "fallback") {
      if (active.inFallback) {
        throw new Error(
          `${loc}: Duplicate @strip:${marker.module}:fallback in block opened at line ${active.startLine}`,
        );
      }
      active.inFallback = true;
      continue;
    }

    active = null;
  }

  if (active !== null) {
    throw new Error(
      `${formatLocation(filePath, active.startLine)}: Unclosed @strip:${active.module}:start`,
    );
  }
}

/**
 * Returns valid @strip marker occurrences found in source text.
 */
export function findStripMarkers(
  content: string,
  moduleName?: StripModule,
  filePath?: string,
): MarkerOccurrence[] {
  validateMarkers(content, filePath);
  const lines = content.split(/\r?\n/);
  const matches: MarkerOccurrence[] = [];

  for (let index = 0; index < lines.length; index++) {
    const lineNumber = index + 1;
    const marker = parseMarkerLine(lines[index] ?? "", lineNumber, filePath);
    if (!marker) {
      continue;
    }
    if (moduleName && marker.module !== moduleName) {
      continue;
    }
    matches.push({
      line: lineNumber,
      module: marker.module,
      kind: marker.kind,
      syntax: marker.syntax,
    });
  }

  return matches;
}

function uncommentFallbackLines(lines: string[]): string[] {
  const result: string[] = [];
  let inMultilineJsxComment = false;

  for (const line of lines) {
    if (inMultilineJsxComment) {
      if (/^\s*\*\/\}\s*$/.test(line)) {
        inMultilineJsxComment = false;
        continue;
      }
      const closeInline = line.match(/^(.*?) ?\*\/\}\s*$/);
      if (closeInline) {
        inMultilineJsxComment = false;
        const text = closeInline[1] ?? "";
        result.push(text.trim() === "" ? "" : text);
        continue;
      }
      result.push(line);
      continue;
    }

    const jsxSingle = line.match(
      /^(\s*)\{\/\* ?((?:(?!\*\/\}).)*?) ?\*\/\}\s*$/,
    );
    if (jsxSingle) {
      const indent = jsxSingle[1] ?? "";
      const inner = jsxSingle[2] ?? "";
      result.push(inner.trim() === "" ? "" : `${indent}${inner}`);
      continue;
    }

    if (/^\s*\{\/\*\s*$/.test(line)) {
      inMultilineJsxComment = true;
      continue;
    }

    const jsxOpenInline = line.match(/^(\s*)\{\/\* ?(.*)$/);
    if (jsxOpenInline) {
      inMultilineJsxComment = true;
      const indent = jsxOpenInline[1] ?? "";
      const rest = jsxOpenInline[2] ?? "";
      result.push(rest.trim() === "" ? "" : `${indent}${rest}`);
      continue;
    }

    const tsLine = line.match(/^(\s*)\/\/ ?(.*)$/);
    if (tsLine) {
      const indent = tsLine[1] ?? "";
      const rest = tsLine[2] ?? "";
      result.push(rest.trim() === "" ? "" : `${indent}${rest}`);
      continue;
    }

    result.push(line);
  }

  return result;
}

/**
 * Strips all blocks belonging to `moduleName`, activating any fallback sections
 * while preserving markers belonging to other modules intact.
 */
export function processMarkers(
  content: string,
  moduleName: StripModule,
  filePath?: string,
): string {
  validateMarkers(content, filePath);

  if (content === "") {
    return "";
  }

  const eol = content.includes("\r\n") ? "\r\n" : "\n";
  const hasTrailingNewline = /\r?\n$/.test(content);
  const body = hasTrailingNewline ? content.replace(/\r?\n$/, "") : content;
  const lines = body.split(/\r?\n/);

  const out: string[] = [];
  let state: "normal" | "target_primary" | "target_fallback" = "normal";
  let fallbackBuffer: string[] = [];
  let justRemovedEmptyBlock = false;

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index] ?? "";
    const lineNumber = index + 1;
    const marker = parseMarkerLine(line, lineNumber, filePath);

    if (state === "normal") {
      if (marker && marker.module === moduleName && marker.kind === "start") {
        state = "target_primary";
        fallbackBuffer = [];
        continue;
      }

      if (
        justRemovedEmptyBlock &&
        line === "" &&
        (out.length === 0 || out[out.length - 1] === "")
      ) {
        continue;
      }

      justRemovedEmptyBlock = false;
      out.push(line);
      continue;
    }

    if (state === "target_primary") {
      if (marker && marker.module === moduleName) {
        if (marker.kind === "fallback") {
          state = "target_fallback";
          continue;
        }
        if (marker.kind === "end") {
          state = "normal";
          justRemovedEmptyBlock = true;
          continue;
        }
      }
      continue;
    }

    // state === "target_fallback"
    if (marker && marker.module === moduleName && marker.kind === "end") {
      const uncommented = uncommentFallbackLines(fallbackBuffer);
      if (uncommented.length > 0) {
        out.push(...uncommented);
        justRemovedEmptyBlock = false;
      } else {
        justRemovedEmptyBlock = true;
      }
      fallbackBuffer = [];
      state = "normal";
      continue;
    }

    fallbackBuffer.push(line);
  }

  if (justRemovedEmptyBlock && out.length > 0 && out[out.length - 1] === "") {
    out.pop();
  }

  if (out.length === 0) {
    return "";
  }

  return out.join(eol) + (hasTrailingNewline ? eol : "");
}

function toPosixRelPath(rootDir: string, targetPath: string): string {
  return path.relative(rootDir, targetPath).split(path.sep).join("/");
}

function isExcludedPath(
  relPosixPath: string,
  excludedRelPaths?: ReadonlySet<string>,
): boolean {
  for (const prefix of SKIP_REL_PREFIXES) {
    if (relPosixPath === prefix || relPosixPath.startsWith(`${prefix}/`)) {
      return true;
    }
  }
  if (!excludedRelPaths) {
    return false;
  }
  for (const excluded of excludedRelPaths) {
    if (relPosixPath === excluded || relPosixPath.startsWith(`${excluded}/`)) {
      return true;
    }
  }
  return false;
}

/**
 * Walks processable source/test files under `rootDir`, skipping non-source
 * directories (`node_modules`, `.git`, `.next`, `drizzle`, `docs`, `scripts`,
 * `tests/scripts`) and any `excludedRelPaths`.
 */
export async function walkProcessableFiles(
  rootDir: string,
  excludedRelPaths?: ReadonlySet<string>,
): Promise<string[]> {
  const resolvedRoot = path.resolve(rootDir);
  const collected: string[] = [];

  async function walk(currentDir: string): Promise<void> {
    const entries = await readdir(currentDir, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      const relPosix = toPosixRelPath(resolvedRoot, fullPath);

      if (entry.isDirectory()) {
        if (
          SKIP_DIRS.has(entry.name) ||
          isExcludedPath(relPosix, excludedRelPaths)
        ) {
          continue;
        }
        await walk(fullPath);
        continue;
      }

      if (!entry.isFile()) {
        continue;
      }

      if (isExcludedPath(relPosix, excludedRelPaths)) {
        continue;
      }

      const ext = path.extname(entry.name);
      if (PROCESSABLE_EXTENSIONS.has(ext)) {
        collected.push(fullPath);
      }
    }
  }

  await walk(resolvedRoot);
  return collected;
}

async function exists(targetPath: string): Promise<boolean> {
  try {
    await access(targetPath);
    return true;
  } catch {
    return false;
  }
}

async function readPackageJson(
  rootDir: string,
): Promise<{ path: string; data: PackageJsonShape } | null> {
  const pkgPath = path.join(path.resolve(rootDir), "package.json");
  if (!(await exists(pkgPath))) {
    return null;
  }
  const raw = await readFile(pkgPath, "utf8");
  return {
    path: pkgPath,
    data: JSON.parse(raw) as PackageJsonShape,
  };
}

async function writePackageJson(
  pkgPath: string,
  data: PackageJsonShape,
): Promise<void> {
  await writeFile(pkgPath, JSON.stringify(data, null, 2) + "\n", "utf8");
}

/**
 * Updates `name` inside `<rootDir>/package.json`.
 */
export async function updatePackageJsonName(
  rootDir: string,
  name: string,
): Promise<void> {
  const trimmed = name.trim();
  if (!trimmed) {
    throw new Error("Package name must not be empty");
  }

  const pkg = await readPackageJson(rootDir);
  if (!pkg) {
    throw new Error(`package.json not found in ${path.resolve(rootDir)}`);
  }

  pkg.data.name = trimmed;
  await writePackageJson(pkg.path, pkg.data);
}

async function removePathIfPresent(
  rootDir: string,
  relPath: string,
): Promise<boolean> {
  const fullPath = path.join(path.resolve(rootDir), relPath);
  if (!(await exists(fullPath))) {
    return false;
  }
  await rm(fullPath, { recursive: true, force: true });
  return true;
}

async function removeEmptyDirIfPresent(
  rootDir: string,
  relDir: string,
): Promise<void> {
  const fullDir = path.join(path.resolve(rootDir), relDir);
  if (!(await exists(fullDir))) {
    return;
  }
  const entries = await readdir(fullDir);
  if (entries.length === 0) {
    await rm(fullDir, { recursive: true, force: true });
  }
}

/**
 * Removes setup/strip scripts from package.json and deletes `scripts/`,
 * `tests/scripts/`, and `tests/db/schema-and-strip.test.ts` when present.
 */
export async function cleanupSetupArtifacts(
  rootDir: string,
): Promise<{ removedScripts: string[]; deletedPaths: string[] }> {
  const resolvedRoot = path.resolve(rootDir);
  const removedScripts: string[] = [];
  const deletedPaths: string[] = [];

  const pkg = await readPackageJson(resolvedRoot);
  if (pkg?.data.scripts) {
    let changed = false;
    for (const scriptName of ALL_STRIP_AND_SETUP_SCRIPTS) {
      if (Object.prototype.hasOwnProperty.call(pkg.data.scripts, scriptName)) {
        delete pkg.data.scripts[scriptName];
        removedScripts.push(scriptName);
        changed = true;
      }
    }
    if (changed) {
      await writePackageJson(pkg.path, pkg.data);
    }
  }

  for (const relPath of SETUP_CLEANUP_PATHS) {
    if (await removePathIfPresent(resolvedRoot, relPath)) {
      deletedPaths.push(relPath);
    }
  }

  await removeEmptyDirIfPresent(resolvedRoot, "tests/db");

  return { removedScripts, deletedPaths };
}

/**
 * Deterministically strips `moduleName` from `rootDir`:
 * 1. Validates markers across ALL processable files before mutating disk.
 * 2. Writes updated files with target module markers/blocks stripped.
 * 3. Deletes manifest `deletePaths`.
 * 4. Removes module script from `package.json`; when neither `strip:tenant` nor
 *    `strip:rbac` remains and `keepScripts` is false, cleans up setup scripts,
 *    `scripts/`, `tests/scripts/`, and `tests/db/schema-and-strip.test.ts`.
 */
export async function stripModuleInDir(
  rootDir: string,
  moduleName: StripModule,
  opts: StripModuleOptions = {},
): Promise<StripResult> {
  const resolvedRoot = path.resolve(rootDir);
  const manifest = STRIP_MANIFESTS[moduleName];
  const deletePathSet = new Set(manifest.deletePaths);

  const files = await walkProcessableFiles(resolvedRoot, deletePathSet);
  const pendingWrites: Array<{
    fullPath: string;
    relPath: string;
    content: string;
  }> = [];

  // Phase 1: Read and validate every file before touching disk.
  for (const fullPath of files) {
    const relPath = toPosixRelPath(resolvedRoot, fullPath);
    const original = await readFile(fullPath, "utf8");
    const processed = processMarkers(original, moduleName, relPath);
    if (processed !== original) {
      pendingWrites.push({ fullPath, relPath, content: processed });
    }
  }

  if (opts.dryRun) {
    const existingDeletes: string[] = [];
    for (const relPath of manifest.deletePaths) {
      if (await exists(path.join(resolvedRoot, relPath))) {
        existingDeletes.push(relPath);
      }
    }
    return {
      module: moduleName,
      deletedPaths: existingDeletes,
      modifiedFiles: pendingWrites.map((item) => item.relPath),
      removedScripts: [...manifest.removeScripts],
      cleanedUpScriptsDir: false,
    };
  }

  // Phase 2: Mutate disk only after full validation passes.
  for (const item of pendingWrites) {
    await writeFile(item.fullPath, item.content, "utf8");
  }

  const deletedPaths: string[] = [];
  for (const relPath of manifest.deletePaths) {
    if (await removePathIfPresent(resolvedRoot, relPath)) {
      deletedPaths.push(relPath);
    }
  }

  const removedScripts: string[] = [];
  let cleanedUpScriptsDir = false;
  const pkg = await readPackageJson(resolvedRoot);

  if (pkg) {
    const scripts = pkg.data.scripts ?? {};
    let pkgChanged = false;

    for (const scriptName of manifest.removeScripts) {
      if (Object.prototype.hasOwnProperty.call(scripts, scriptName)) {
        delete scripts[scriptName];
        removedScripts.push(scriptName);
        pkgChanged = true;
      }
    }

    const hasRemainingStripScript =
      Object.prototype.hasOwnProperty.call(scripts, "strip:tenant") ||
      Object.prototype.hasOwnProperty.call(scripts, "strip:rbac");

    if (pkgChanged) {
      pkg.data.scripts = scripts;
      await writePackageJson(pkg.path, pkg.data);
    }

    if (!hasRemainingStripScript && !opts.keepScripts) {
      const cleanup = await cleanupSetupArtifacts(resolvedRoot);
      removedScripts.push(...cleanup.removedScripts);
      deletedPaths.push(...cleanup.deletedPaths);
      cleanedUpScriptsDir = true;
    }
  } else if (!opts.keepScripts) {
    const cleanup = await cleanupSetupArtifacts(resolvedRoot);
    deletedPaths.push(...cleanup.deletedPaths);
    cleanedUpScriptsDir = cleanup.deletedPaths.length > 0;
  }

  return {
    module: moduleName,
    deletedPaths,
    modifiedFiles: pendingWrites.map((item) => item.relPath),
    removedScripts,
    cleanedUpScriptsDir,
  };
}
