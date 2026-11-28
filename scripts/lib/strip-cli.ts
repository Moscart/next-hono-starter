import { stripModuleInDir, type StripResult } from "./strip-engine";
import type { StripModule } from "./strip-manifest";

interface StripCliOptions {
  keepScripts: boolean;
  dryRun: boolean;
}

function parseStripCliArgs(
  argv: string[],
  moduleName: StripModule,
  description: string,
): StripCliOptions | null {
  let keepScripts = false;
  let dryRun = false;

  for (const arg of argv) {
    if (arg === "--") {
      continue;
    }
    if (arg === "--keep-scripts") {
      keepScripts = true;
    } else if (arg === "--dry-run") {
      dryRun = true;
    } else if (arg === "--help" || arg === "-h") {
      console.log(
        `Usage: pnpm strip:${moduleName} [--keep-scripts] [--dry-run]\n${description}`,
      );
      return null;
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  return { keepScripts, dryRun };
}

function printStripResult(result: StripResult, dryRun: boolean): void {
  const prefix = dryRun ? "[dry-run] " : "";
  console.log(`${prefix}Stripped module: ${result.module}`);
  console.log(`  Modified files: ${result.modifiedFiles.length}`);
  console.log(`  Deleted paths: ${result.deletedPaths.length}`);
  if (result.removedScripts.length > 0) {
    console.log(`  Removed scripts: ${result.removedScripts.join(", ")}`);
  }
  if (result.cleanedUpScriptsDir) {
    console.log("  Cleaned up scripts/ and strip tests");
  }
}

/**
 * Shared entrypoint runner for `scripts/strip-tenant.ts` and `scripts/strip-rbac.ts`.
 */
export async function runStripCli(
  moduleName: StripModule,
  description: string,
): Promise<void> {
  try {
    const opts = parseStripCliArgs(
      process.argv.slice(2),
      moduleName,
      description,
    );
    if (!opts) {
      return;
    }
    const result = await stripModuleInDir(process.cwd(), moduleName, opts);
    printStripResult(result, opts.dryRun);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`strip:${moduleName} failed: ${message}`);
    process.exitCode = 1;
  }
}
