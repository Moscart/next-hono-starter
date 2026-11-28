import "dotenv/config";
import { getPool, hasPool } from "./index";
// @strip:rbac:start
import { ensureGlobalSystemRoles } from "@/server/modules/rbac/rbac.bootstrap";
// @strip:rbac:end

async function seed(): Promise<void> {
  // @strip:rbac:start
  await ensureGlobalSystemRoles();
  // @strip:rbac:end
  console.log("Database seed completed.");
}

seed()
  .catch((error: unknown) => {
    console.error("Database seed failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (hasPool()) {
      await getPool().end();
    }
  });
