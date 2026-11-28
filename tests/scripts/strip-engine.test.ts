import {
  access,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  processMarkers,
  stripModuleInDir,
  updatePackageJsonName,
  validateMarkers,
} from "../../scripts/lib/strip-engine";
import { STRIP_MANIFESTS } from "../../scripts/lib/strip-manifest";
import { shouldCopyEntry } from "../../scripts/verify-strip";

const tempDirs: string[] = [];

async function createTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), "strip-engine-test-"));
  tempDirs.push(dir);
  return dir;
}

async function writeTempFile(
  rootDir: string,
  relPath: string,
  content: string,
): Promise<void> {
  const fullPath = path.join(rootDir, relPath);
  await mkdir(path.dirname(fullPath), { recursive: true });
  await writeFile(fullPath, content, "utf8");
}

async function pathExists(targetPath: string): Promise<boolean> {
  try {
    await access(targetPath);
    return true;
  } catch {
    return false;
  }
}

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
  );
});

describe("validateMarkers", () => {
  it("accepts balanced TS/JS and JSX markers including fallback blocks", () => {
    const content = [
      "import { z } from 'zod';",
      "// @strip:tenant:start",
      "const tenantField = z.string();",
      "// @strip:tenant:fallback",
      "// const globalField = z.string();",
      "// @strip:tenant:end",
      "export function Panel() {",
      "  return (",
      "    <div>",
      "      {/* @strip:rbac:start */}",
      "      <AdminButton />",
      "      {/* @strip:rbac:fallback */}",
      "      {/* <MemberBadge /> */}",
      "      {/* @strip:rbac:end */}",
      "    </div>",
      "  );",
      "}",
    ].join("\n");

    expect(() => validateMarkers(content, "src/example.tsx")).not.toThrow();
  });

  it("throws with filePath and 1-based line number on nested markers", () => {
    const content = [
      "const a = 1;",
      "// @strip:tenant:start",
      "const b = 2;",
      "// @strip:rbac:start",
      "const c = 3;",
      "// @strip:rbac:end",
      "// @strip:tenant:end",
    ].join("\n");

    expect(() => validateMarkers(content, "src/nested.ts")).toThrow(
      /src\/nested\.ts:4\b/,
    );
  });

  it("throws with filePath and 1-based line number on unclosed start marker", () => {
    const content = [
      "const a = 1;",
      "const b = 2;",
      "// @strip:rbac:start",
      "const c = 3;",
    ].join("\n");

    expect(() => validateMarkers(content, "src/unclosed.ts")).toThrow(
      /src\/unclosed\.ts:3\b/,
    );
  });

  it("throws with filePath and line number on orphan, duplicate, or mismatched markers", () => {
    const orphanEnd = ["const a = 1;", "// @strip:tenant:end"].join("\n");
    expect(() => validateMarkers(orphanEnd, "src/orphan-end.ts")).toThrow(
      /src\/orphan-end\.ts:2\b/,
    );

    const orphanFallback = ["// @strip:rbac:fallback"].join("\n");
    expect(() =>
      validateMarkers(orphanFallback, "src/orphan-fallback.ts"),
    ).toThrow(/src\/orphan-fallback\.ts:1\b/);

    const duplicateFallback = [
      "// @strip:tenant:start",
      "const a = 1;",
      "// @strip:tenant:fallback",
      "// const b = 2;",
      "// @strip:tenant:fallback",
      "// const c = 3;",
      "// @strip:tenant:end",
    ].join("\n");
    expect(() =>
      validateMarkers(duplicateFallback, "src/dup-fallback.ts"),
    ).toThrow(/src\/dup-fallback\.ts:5\b/);

    const mismatchedModule = [
      "// @strip:tenant:start",
      "const a = 1;",
      "// @strip:rbac:end",
    ].join("\n");
    expect(() =>
      validateMarkers(mismatchedModule, "src/mismatch-mod.ts"),
    ).toThrow(/src\/mismatch-mod\.ts:3\b/);

    const mismatchedSyntax = [
      "{/* @strip:tenant:start */}",
      "<TenantBox />",
      "// @strip:tenant:end",
    ].join("\n");
    expect(() =>
      validateMarkers(mismatchedSyntax, "src/mismatch-syntax.tsx"),
    ).toThrow(/src\/mismatch-syntax\.tsx:3\b/);
  });

  it("throws with filePath and line number on malformed @strip directives", () => {
    const badModule = ["// @strip:unknown:start", "// @strip:unknown:end"].join(
      "\n",
    );
    expect(() => validateMarkers(badModule, "src/bad-mod.ts")).toThrow(
      /src\/bad-mod\.ts:1\b/,
    );
  });
});

describe("processMarkers", () => {
  it("removes TS blocks for target module while keeping other module markers intact", () => {
    const input = [
      "import { base } from './base';",
      "// @strip:tenant:start",
      "import { tenantHelper } from './tenant';",
      "// @strip:tenant:end",
      "// @strip:rbac:start",
      "import { rbacHelper } from './rbac';",
      "// @strip:rbac:end",
      "",
      "// @strip:tenant:start",
      "export const tenantFlag = true;",
      "// @strip:tenant:end",
      "",
      "export const core = base;",
      "",
    ].join("\n");

    const output = processMarkers(input, "tenant", "src/sample.ts");

    expect(output).toBe(
      [
        "import { base } from './base';",
        "// @strip:rbac:start",
        "import { rbacHelper } from './rbac';",
        "// @strip:rbac:end",
        "",
        "export const core = base;",
        "",
      ].join("\n"),
    );
  });

  it("uncomments TS fallback lines preserving nested indentation and empty comment lines", () => {
    const input = [
      "export const schema = {",
      "  id: 'core',",
      "  // @strip:rbac:start",
      "  rbacRoleId: 'role-1',",
      "  // @strip:rbac:fallback",
      "  // memberRole: {",
      "  //   type: 'member',",
      "  //",
      "  //   default: true,",
      "  // },",
      "  // @strip:rbac:end",
      "};",
      "",
    ].join("\n");

    const output = processMarkers(input, "rbac", "src/schema.ts");

    expect(output).toBe(
      [
        "export const schema = {",
        "  id: 'core',",
        "  memberRole: {",
        "    type: 'member',",
        "",
        "    default: true,",
        "  },",
        "};",
        "",
      ].join("\n"),
    );
  });

  it("handles JSX removal and JSX fallback uncommenting preserving indentation", () => {
    const input = [
      "export function Nav() {",
      "  return (",
      "    <nav>",
      "      {/* @strip:tenant:start */}",
      "      <TenantSwitcher />",
      "      {/* @strip:tenant:end */}",
      "      {/* @strip:rbac:start */}",
      "      <RolesLink />",
      "      {/* @strip:rbac:fallback */}",
      "      {/* <SimpleRoleBadge /> */}",
      "      {/* @strip:rbac:end */}",
      "      {/* @strip:tenant:start */}",
      "      <InviteDialog />",
      "      {/* @strip:tenant:fallback */}",
      "      {/* <SingleTenantBanner> */}",
      "      {/*   <span>Global</span> */}",
      "      {/* </SingleTenantBanner> */}",
      "      {/* @strip:tenant:end */}",
      "    </nav>",
      "  );",
      "}",
      "",
    ].join("\n");

    const afterRbac = processMarkers(input, "rbac", "src/nav.tsx");
    expect(afterRbac).toContain("      <SimpleRoleBadge />");
    expect(afterRbac).not.toContain("<RolesLink />");
    expect(afterRbac).toContain("{/* @strip:tenant:start */}");

    const afterBoth = processMarkers(afterRbac, "tenant", "src/nav.tsx");
    expect(afterBoth).toBe(
      [
        "export function Nav() {",
        "  return (",
        "    <nav>",
        "      <SimpleRoleBadge />",
        "      <SingleTenantBanner>",
        "        <span>Global</span>",
        "      </SingleTenantBanner>",
        "    </nav>",
        "  );",
        "}",
        "",
      ].join("\n"),
    );
  });

  it("supports // lines and multiline {/* ... */} blocks inside JSX fallback", () => {
    const input = [
      "<div>",
      "  {/* @strip:tenant:start */}",
      "  <TenantMenu />",
      "  {/* @strip:tenant:fallback */}",
      "  {/*",
      "    <CoreMenu>",
      "      <Item />",
      "    </CoreMenu>",
      "  */}",
      "  // <InlineCommentedFallback />",
      "  {/* @strip:tenant:end */}",
      "</div>",
    ].join("\n");

    const output = processMarkers(input, "tenant", "src/menu.tsx");
    expect(output).toBe(
      [
        "<div>",
        "    <CoreMenu>",
        "      <Item />",
        "    </CoreMenu>",
        "  <InlineCommentedFallback />",
        "</div>",
      ].join("\n"),
    );
  });

  it("throws with filePath and line number if markers are invalid even for another module", () => {
    const input = ["// @strip:rbac:start", "const broken = true;"].join("\n");

    expect(() => processMarkers(input, "tenant", "src/broken.ts")).toThrow(
      /src\/broken\.ts:1\b/,
    );
  });
});

describe("updatePackageJsonName", () => {
  it("updates package.json name while preserving scripts and formatting", async () => {
    const dir = await createTempDir();
    await writeTempFile(
      dir,
      "package.json",
      JSON.stringify(
        {
          name: "next-boilerplate",
          version: "0.1.0",
          scripts: { dev: "next dev" },
        },
        null,
        2,
      ) + "\n",
    );

    await updatePackageJsonName(dir, "acme-saas");

    const updated = JSON.parse(
      await readFile(path.join(dir, "package.json"), "utf8"),
    );
    expect(updated.name).toBe("acme-saas");
    expect(updated.scripts.dev).toBe("next dev");
  });
});

describe("stripModuleInDir", () => {
  it("validates all processed files before mutating disk", async () => {
    const dir = await createTempDir();
    await writeTempFile(
      dir,
      "package.json",
      JSON.stringify(
        {
          name: "test-app",
          scripts: {
            "strip:tenant": "tsx scripts/strip-tenant.ts",
            "strip:rbac": "tsx scripts/strip-rbac.ts",
          },
        },
        null,
        2,
      ),
    );
    await writeTempFile(
      dir,
      "src/valid.ts",
      [
        "export const keep = 1;",
        "// @strip:tenant:start",
        "export const drop = 2;",
        "// @strip:tenant:end",
      ].join("\n"),
    );
    await writeTempFile(
      dir,
      "src/invalid.ts",
      ["// @strip:tenant:start", "// @strip:rbac:start"].join("\n"),
    );
    await writeTempFile(
      dir,
      "src/server/middleware/tenant.middleware.ts",
      "export const tenantMw = true;\n",
    );

    await expect(stripModuleInDir(dir, "tenant")).rejects.toThrow(
      /src\/invalid\.ts:2\b/,
    );

    expect(await readFile(path.join(dir, "src/valid.ts"), "utf8")).toContain(
      "export const drop = 2;",
    );
    expect(
      await pathExists(
        path.join(dir, "src/server/middleware/tenant.middleware.ts"),
      ),
    ).toBe(true);
  });

  it("strips tenant manifest paths, updates package.json, and keeps scripts/ when rbac remains", async () => {
    const dir = await createTempDir();
    await writeTempFile(
      dir,
      "package.json",
      JSON.stringify(
        {
          name: "test-app",
          scripts: {
            dev: "next dev",
            setup: "tsx scripts/setup.ts",
            "strip:tenant": "tsx scripts/strip-tenant.ts",
            "strip:rbac": "tsx scripts/strip-rbac.ts",
            "verify:strip": "tsx scripts/verify-strip.ts",
          },
        },
        null,
        2,
      ) + "\n",
    );

    for (const relPath of STRIP_MANIFESTS.tenant.deletePaths) {
      if (path.extname(relPath)) {
        await writeTempFile(dir, relPath, "export const removed = true;\n");
      } else {
        await writeTempFile(
          dir,
          path.join(relPath, "index.ts"),
          "export const removedDir = true;\n",
        );
      }
    }

    await writeTempFile(
      dir,
      "src/shared/permissions.ts",
      [
        "export const PERMS = {",
        "  roleRead: true,",
        "  // @strip:tenant:start",
        "  tenantUpdate: true,",
        "  // @strip:tenant:end",
        "};",
      ].join("\n"),
    );
    await writeTempFile(dir, "scripts/setup.ts", "// setup\n");
    await writeTempFile(
      dir,
      "tests/scripts/strip-engine.test.ts",
      "// @strip:tenant:start invalid inside ignored tests/scripts\n",
    );
    await writeTempFile(
      dir,
      "tests/db/schema-and-strip.test.ts",
      "export const dbStripTest = true;\n",
    );
    await writeTempFile(
      dir,
      "docs/guide.md",
      "// @strip:tenant:start docs should be skipped\n",
    );

    await stripModuleInDir(dir, "tenant");

    for (const relPath of STRIP_MANIFESTS.tenant.deletePaths) {
      expect(await pathExists(path.join(dir, relPath))).toBe(false);
    }

    const perms = await readFile(
      path.join(dir, "src/shared/permissions.ts"),
      "utf8",
    );
    expect(perms).not.toContain("tenantUpdate");
    expect(perms).toContain("roleRead");

    const pkg = JSON.parse(
      await readFile(path.join(dir, "package.json"), "utf8"),
    );
    expect(pkg.scripts["strip:tenant"]).toBeUndefined();
    expect(pkg.scripts["strip:rbac"]).toBe("tsx scripts/strip-rbac.ts");
    expect(pkg.scripts.setup).toBe("tsx scripts/setup.ts");
    expect(pkg.scripts["verify:strip"]).toBe("tsx scripts/verify-strip.ts");
    expect(await pathExists(path.join(dir, "scripts/setup.ts"))).toBe(true);
    expect(
      await pathExists(path.join(dir, "tests/scripts/strip-engine.test.ts")),
    ).toBe(true);
    expect(
      await pathExists(path.join(dir, "tests/db/schema-and-strip.test.ts")),
    ).toBe(true);
  });

  it("removes setup/verify:strip scripts, scripts/, and scripts-dependent tests once no strip scripts remain", async () => {
    const dir = await createTempDir();
    await writeTempFile(
      dir,
      "package.json",
      JSON.stringify(
        {
          name: "test-app",
          scripts: {
            dev: "next dev",
            test: "vitest run",
            setup: "tsx scripts/setup.ts",
            "strip:tenant": "tsx scripts/strip-tenant.ts",
            "strip:rbac": "tsx scripts/strip-rbac.ts",
            "verify:strip": "tsx scripts/verify-strip.ts",
          },
        },
        null,
        2,
      ) + "\n",
    );

    for (const relPath of [
      ...STRIP_MANIFESTS.tenant.deletePaths,
      ...STRIP_MANIFESTS.rbac.deletePaths,
    ]) {
      if (path.extname(relPath)) {
        await writeTempFile(dir, relPath, "export const removed = true;\n");
      } else {
        await writeTempFile(
          dir,
          path.join(relPath, "index.ts"),
          "export const removedDir = true;\n",
        );
      }
    }

    await writeTempFile(
      dir,
      "src/app/layout.tsx",
      [
        "export default function Layout() {",
        "  return (",
        "    <div>",
        "      {/* @strip:tenant:start */}",
        "      <TenantNav />",
        "      {/* @strip:tenant:end */}",
        "      {/* @strip:rbac:start */}",
        "      <RbacNav />",
        "      {/* @strip:rbac:end */}",
        "    </div>",
        "  );",
        "}",
      ].join("\n"),
    );
    await writeTempFile(dir, "scripts/lib/strip-engine.ts", "// engine\n");
    await writeTempFile(dir, "tests/scripts/strip-engine.test.ts", "// test\n");
    await writeTempFile(dir, "tests/db/schema-and-strip.test.ts", "// test\n");
    await writeTempFile(dir, "tests/config/env-and-auth.test.ts", "// keep\n");

    await stripModuleInDir(dir, "tenant");
    expect(await pathExists(path.join(dir, "scripts"))).toBe(true);

    await stripModuleInDir(dir, "rbac");

    for (const relPath of STRIP_MANIFESTS.rbac.deletePaths) {
      expect(await pathExists(path.join(dir, relPath))).toBe(false);
    }

    const pkg = JSON.parse(
      await readFile(path.join(dir, "package.json"), "utf8"),
    );
    expect(pkg.scripts).toEqual({
      dev: "next dev",
      test: "vitest run",
    });

    expect(await pathExists(path.join(dir, "scripts"))).toBe(false);
    expect(await pathExists(path.join(dir, "tests/scripts"))).toBe(false);
    expect(
      await pathExists(path.join(dir, "tests/db/schema-and-strip.test.ts")),
    ).toBe(false);
    expect(
      await pathExists(path.join(dir, "tests/config/env-and-auth.test.ts")),
    ).toBe(true);
  });

  it("keeps scripts/ and setup scripts when keepScripts is true", async () => {
    const dir = await createTempDir();
    await writeTempFile(
      dir,
      "package.json",
      JSON.stringify(
        {
          name: "test-app",
          scripts: {
            setup: "tsx scripts/setup.ts",
            "strip:rbac": "tsx scripts/strip-rbac.ts",
            "verify:strip": "tsx scripts/verify-strip.ts",
          },
        },
        null,
        2,
      ) + "\n",
    );
    await writeTempFile(dir, "scripts/setup.ts", "// setup\n");
    await writeTempFile(dir, "tests/scripts/strip-engine.test.ts", "// test\n");
    await writeTempFile(dir, "tests/db/schema-and-strip.test.ts", "// test\n");

    await stripModuleInDir(dir, "rbac", { keepScripts: true });

    const pkg = JSON.parse(
      await readFile(path.join(dir, "package.json"), "utf8"),
    );
    expect(pkg.scripts["strip:rbac"]).toBeUndefined();
    expect(pkg.scripts.setup).toBe("tsx scripts/setup.ts");
    expect(pkg.scripts["verify:strip"]).toBe("tsx scripts/verify-strip.ts");
    expect(await pathExists(path.join(dir, "scripts/setup.ts"))).toBe(true);
    expect(
      await pathExists(path.join(dir, "tests/scripts/strip-engine.test.ts")),
    ).toBe(true);
  });
});

describe("shouldCopyEntry (verify-strip workspace filter)", () => {
  it("excludes .env and .env.* secret files while keeping .env.example", () => {
    expect(shouldCopyEntry(".env")).toBe(false);
    expect(shouldCopyEntry(".env.local")).toBe(false);
    expect(shouldCopyEntry(".env.production.local")).toBe(false);
    expect(shouldCopyEntry("nested/.env.test")).toBe(false);
    expect(shouldCopyEntry(".env.example")).toBe(true);
    expect(shouldCopyEntry("node_modules")).toBe(false);
    expect(shouldCopyEntry("node_modules/pkg")).toBe(false);
    expect(shouldCopyEntry("src/config/env.ts")).toBe(true);
  });
});
