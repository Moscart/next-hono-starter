import { spawn } from "node:child_process";
import {
  access,
  cp,
  mkdtemp,
  readFile,
  rm,
  symlink,
  unlink,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { findStripMarkers, walkProcessableFiles } from "./lib/strip-engine";
import {
  SETUP_CLEANUP_PATHS,
  STRIP_MANIFESTS,
  type StripModule,
} from "./lib/strip-manifest";

type VerifyMode = "full" | "no-rbac" | "no-tenant" | "core-only";

interface ModeConfig {
  mode: VerifyMode;
  setupArgs: string[];
  strippedModules: StripModule[];
}

const MODE_CONFIGS: readonly ModeConfig[] = [
  {
    mode: "full",
    setupArgs: [],
    strippedModules: [],
  },
  {
    mode: "no-rbac",
    setupArgs: ["--name", "verify-no-rbac", "--no-rbac"],
    strippedModules: ["rbac"],
  },
  {
    mode: "no-tenant",
    setupArgs: ["--name", "verify-no-tenant", "--no-tenant"],
    strippedModules: ["tenant"],
  },
  {
    mode: "core-only",
    setupArgs: ["--name", "verify-core-only", "--no-tenant", "--no-rbac"],
    strippedModules: ["tenant", "rbac"],
  },
];

const COPY_EXCLUDE_DIRS = new Set([
  "node_modules",
  ".next",
  ".git",
  ".superpowers",
  "drizzle",
  "tsconfig.tsbuildinfo",
  "coverage",
  "out",
  "build",
]);

/**
 * Returns whether a workspace-relative path should be copied into temp strip-verification dirs.
 * Excludes build artifacts, git metadata, and real `.env*` secret files while keeping `.env.example`.
 */
export function shouldCopyEntry(relativePath: string): boolean {
  if (!relativePath || relativePath === ".") {
    return true;
  }

  const segments = relativePath.split(/[\\/]/).filter(Boolean);
  const topSegment = segments[0] ?? "";
  if (COPY_EXCLUDE_DIRS.has(topSegment)) {
    return false;
  }

  const baseName = segments[segments.length - 1] ?? "";
  if (
    baseName !== ".env.example" &&
    (baseName === ".env" || baseName.startsWith(".env."))
  ) {
    return false;
  }

  return true;
}

interface VerifyOptions {
  runBuild: boolean;
  modes: VerifyMode[];
}

function parseVerifyArgs(argv: string[]): VerifyOptions {
  let runBuild = false;
  let modes: VerifyMode[] = MODE_CONFIGS.map((m) => m.mode);

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg || arg === "--") {
      continue;
    }
    if (arg === "--build") {
      runBuild = true;
      continue;
    }
    if (arg === "--modes") {
      const value = argv[++i];
      if (!value) {
        throw new Error("--modes requires a comma-separated mode list");
      }
      const parsed = value
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean) as VerifyMode[];
      const validSet = new Set(MODE_CONFIGS.map((m) => m.mode));
      for (const mode of parsed) {
        if (!validSet.has(mode)) {
          throw new Error(`Unknown verify mode: ${mode}`);
        }
      }
      modes = parsed;
      continue;
    }
    if (arg === "--help" || arg === "-h") {
      console.log(
        "Usage: pnpm verify:strip [--build] [--modes full,no-rbac,no-tenant,core-only]",
      );
      process.exit(0);
    }
    throw new Error(`Unknown option: ${arg}`);
  }

  return { runBuild, modes };
}

async function exists(targetPath: string): Promise<boolean> {
  try {
    await access(targetPath);
    return true;
  } catch {
    return false;
  }
}

async function runCommand(
  command: string,
  args: string[],
  cwd: string,
  extraEnv?: NodeJS.ProcessEnv,
): Promise<void> {
  const binDir = path.join(cwd, "node_modules", ".bin");
  const currentPath = process.env.PATH ?? "";

  await new Promise<void>((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      stdio: "inherit",
      env: {
        ...process.env,
        ...extraEnv,
        PATH: `${binDir}${path.delimiter}${currentPath}`,
      },
    });

    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(
          new Error(
            `Command "${command} ${args.join(" ")}" exited with code ${code ?? "null"}`,
          ),
        );
      }
    });
  });
}

async function runPackageScript(
  modeDir: string,
  scriptName: string,
  scripts: Record<string, string>,
): Promise<void> {
  const scriptCmd = scripts[scriptName];
  if (!scriptCmd) {
    throw new Error(
      `Missing package.json script "${scriptName}" in ${modeDir}`,
    );
  }
  await runCommand("sh", ["-c", scriptCmd], modeDir);
}

async function copyWorkspaceForMode(
  sourceDir: string,
  destDir: string,
): Promise<void> {
  await cp(sourceDir, destDir, {
    recursive: true,
    filter: (srcPath) => {
      if (srcPath === sourceDir) {
        return true;
      }
      const rel = path.relative(sourceDir, srcPath);
      return shouldCopyEntry(rel);
    },
  });

  const linkType = process.platform === "win32" ? "junction" : "dir";
  await symlink(
    path.join(sourceDir, "node_modules"),
    path.join(destDir, "node_modules"),
    linkType,
  );
}

async function materializeNodeModulesForBuild(
  sourceDir: string,
  modeDir: string,
): Promise<void> {
  // Turbopack refuses symlinked node_modules whose realpath resolves outside the app root.
  const targetNodeModules = path.join(modeDir, "node_modules");
  await unlink(targetNodeModules);
  await cp(path.join(sourceDir, "node_modules"), targetNodeModules, {
    recursive: true,
    verbatimSymlinks: true,
  });
}

async function assertCleanStrippedState(
  modeDir: string,
  config: ModeConfig,
): Promise<Record<string, string>> {
  const pkgRaw = await readFile(path.join(modeDir, "package.json"), "utf8");
  const pkg = JSON.parse(pkgRaw) as {
    name?: string;
    scripts?: Record<string, string>;
  };
  const scripts = pkg.scripts ?? {};

  if (config.strippedModules.length > 0) {
    const expectedName = `verify-${config.mode}`;
    if (pkg.name !== expectedName) {
      throw new Error(
        `[${config.mode}] Expected package.json name "${expectedName}", got "${pkg.name}"`,
      );
    }

    for (const removedScript of [
      "setup",
      "strip:tenant",
      "strip:rbac",
      "verify:strip",
    ]) {
      if (Object.prototype.hasOwnProperty.call(scripts, removedScript)) {
        throw new Error(
          `[${config.mode}] Expected script "${removedScript}" to be removed from package.json`,
        );
      }
    }

    for (const mod of config.strippedModules) {
      for (const relPath of STRIP_MANIFESTS[mod].deletePaths) {
        if (await exists(path.join(modeDir, relPath))) {
          throw new Error(
            `[${config.mode}] Stripped path still exists: ${relPath}`,
          );
        }
      }
    }

    for (const cleanupPath of SETUP_CLEANUP_PATHS) {
      if (await exists(path.join(modeDir, cleanupPath))) {
        throw new Error(
          `[${config.mode}] Setup cleanup path still exists: ${cleanupPath}`,
        );
      }
    }
  }

  const strippedSet = new Set<StripModule>(config.strippedModules);
  const files = await walkProcessableFiles(modeDir);
  for (const filePath of files) {
    const relPath = path.relative(modeDir, filePath).split(path.sep).join("/");
    const content = await readFile(filePath, "utf8");
    const markers = findStripMarkers(content, undefined, relPath);
    const remaining = markers.find((m) => strippedSet.has(m.module));
    if (remaining) {
      throw new Error(
        `[${config.mode}] Remaining @strip:${remaining.module} marker in ${relPath}:${remaining.line}`,
      );
    }
  }

  return scripts;
}

async function verifyMode(
  sourceDir: string,
  tempRoot: string,
  config: ModeConfig,
  runBuild: boolean,
): Promise<void> {
  const modeDir = path.join(tempRoot, config.mode);
  console.log(`\n=== Verifying mode: ${config.mode} ===`);

  await copyWorkspaceForMode(sourceDir, modeDir);

  if (config.setupArgs.length > 0) {
    const tsxBin = path.join(modeDir, "node_modules", ".bin", "tsx");
    await runCommand(
      tsxBin,
      ["scripts/setup.ts", ...config.setupArgs],
      modeDir,
    );
  }

  const scripts = await assertCleanStrippedState(modeDir, config);

  const nextBin = path.join(modeDir, "node_modules", ".bin", "next");
  await runCommand(nextBin, ["typegen"], modeDir);

  await runPackageScript(modeDir, "typecheck", scripts);
  await runPackageScript(modeDir, "lint", scripts);
  await runPackageScript(modeDir, "test", scripts);

  if (runBuild) {
    await materializeNodeModulesForBuild(sourceDir, modeDir);
    await runPackageScript(modeDir, "build", scripts);
  }

  console.log(`=== Mode ${config.mode}: PASS ===`);
}

async function main(): Promise<void> {
  const rootDir = process.cwd();
  const options = parseVerifyArgs(process.argv.slice(2));
  const selectedConfigs = MODE_CONFIGS.filter((c) =>
    options.modes.includes(c.mode),
  );

  const tempRoot = await mkdtemp(
    path.join(os.tmpdir(), "next-hono-verify-strip-"),
  );

  try {
    for (const config of selectedConfigs) {
      await verifyMode(rootDir, tempRoot, config, options.runBuild);
    }
    console.log(
      `\nAll verified modes passed (${selectedConfigs.map((c) => c.mode).join(", ")}).`,
    );
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
}

const isEntrypoint =
  typeof process.argv[1] === "string" &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`\nverify:strip failed: ${message}`);
    process.exitCode = 1;
  });
}
