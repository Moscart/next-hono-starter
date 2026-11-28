import { readFile } from "node:fs/promises";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import {
  cleanupSetupArtifacts,
  stripModuleInDir,
  updatePackageJsonName,
} from "./lib/strip-engine";

interface SetupOptions {
  name?: string;
  keepTenant: boolean;
  keepRbac: boolean;
  keepScripts: boolean;
  nonInteractive: boolean;
  help: boolean;
}

function parseSetupArgs(argv: string[]): SetupOptions {
  const options: SetupOptions = {
    keepTenant: true,
    keepRbac: true,
    keepScripts: false,
    nonInteractive: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg || arg === "--") {
      continue;
    }
    if (arg === "--help" || arg === "-h") {
      options.help = true;
      continue;
    }
    if (arg === "--no-tenant") {
      options.keepTenant = false;
      options.nonInteractive = true;
      continue;
    }
    if (arg === "--tenant") {
      options.keepTenant = true;
      options.nonInteractive = true;
      continue;
    }
    if (arg === "--no-rbac") {
      options.keepRbac = false;
      options.nonInteractive = true;
      continue;
    }
    if (arg === "--rbac") {
      options.keepRbac = true;
      options.nonInteractive = true;
      continue;
    }
    if (arg === "--keep-scripts") {
      options.keepScripts = true;
      continue;
    }
    if (arg === "--yes" || arg === "-y") {
      options.nonInteractive = true;
      continue;
    }
    if (arg === "--name") {
      const value = argv[++i];
      if (!value || value.startsWith("--")) {
        throw new Error("--name requires a package name value");
      }
      options.name = value.trim();
      options.nonInteractive = true;
      continue;
    }
    if (arg.startsWith("--name=")) {
      const value = arg.slice("--name=".length).trim();
      if (!value) {
        throw new Error("--name requires a non-empty value");
      }
      options.name = value;
      options.nonInteractive = true;
      continue;
    }

    throw new Error(`Unknown option: ${arg}`);
  }

  return options;
}

function printUsage(): void {
  console.log(
    [
      "Usage: pnpm run setup [options]",
      "",
      "Options:",
      "  --name <pkg>      Set package.json name",
      "  --no-tenant       Strip Multi-Tenancy module",
      "  --no-rbac         Strip Hybrid RBAC module",
      "  --keep-scripts    Keep scripts/, strip tests, and setup/strip scripts",
      "  --yes, -y         Accept defaults without interactive prompts",
      "  --help, -h        Show this help message",
    ].join("\n"),
  );
}

async function readCurrentPackageName(rootDir: string): Promise<string> {
  try {
    const raw = await readFile(path.join(rootDir, "package.json"), "utf8");
    const parsed = JSON.parse(raw) as { name?: string };
    return parsed.name?.trim() || "next-hono-starter";
  } catch {
    return "next-hono-starter";
  }
}

async function promptInteractive(
  rootDir: string,
  defaults: SetupOptions,
): Promise<SetupOptions> {
  const currentName = await readCurrentPackageName(rootDir);
  const rl = createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  try {
    const rawName = (
      await rl.question(`Package name (${currentName}): `)
    ).trim();
    const tenantAnswer = (
      await rl.question("Include Multi-Tenancy (tenant) module? (Y/n): ")
    ).trim();
    const rbacAnswer = (
      await rl.question("Include Hybrid RBAC (rbac) module? (Y/n): ")
    ).trim();

    return {
      ...defaults,
      name: rawName || currentName,
      keepTenant: !/^n(o)?$/i.test(tenantAnswer),
      keepRbac: !/^n(o)?$/i.test(rbacAnswer),
    };
  } finally {
    rl.close();
  }
}

function describeMode(keepTenant: boolean, keepRbac: boolean): string {
  if (keepTenant && keepRbac) {
    return "Mode 1: Full (Multi-Tenant + Hybrid RBAC)";
  }
  if (keepTenant && !keepRbac) {
    return "Mode 2: Multi-Tenant Simple (no RBAC)";
  }
  if (!keepTenant && keepRbac) {
    return "Mode 3: Global + Hybrid RBAC (no Tenant)";
  }
  return "Mode 4: Minimal Core (Auth + Hono only)";
}

async function main(): Promise<void> {
  const rootDir = process.cwd();
  let options = parseSetupArgs(process.argv.slice(2));

  if (options.help) {
    printUsage();
    return;
  }

  if (!options.nonInteractive && process.stdin.isTTY) {
    options = await promptInteractive(rootDir, options);
  }

  if (options.name) {
    await updatePackageJsonName(rootDir, options.name);
  }

  if (!options.keepTenant) {
    await stripModuleInDir(rootDir, "tenant", {
      keepScripts: options.keepScripts,
    });
  }

  if (!options.keepRbac) {
    await stripModuleInDir(rootDir, "rbac", {
      keepScripts: options.keepScripts,
    });
  }

  if (!options.keepScripts) {
    await cleanupSetupArtifacts(rootDir);
  }

  console.log(
    `Setup complete (${describeMode(options.keepTenant, options.keepRbac)})`,
  );
  if (options.name) {
    console.log(`  Package name: ${options.name}`);
  }
  console.log(`  Setup scripts: ${options.keepScripts ? "kept" : "removed"}`);
  console.log("");
  console.log("Next steps:");
  console.log("  1. cp .env.example .env");
  console.log("  2. docker compose up -d");
  console.log("  3. pnpm db:push && pnpm db:seed");
  console.log("  4. pnpm dev");
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`setup failed: ${message}`);
  process.exitCode = 1;
});
