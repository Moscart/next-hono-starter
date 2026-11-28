import "dotenv/config";
import { getPool } from "./index";

async function seed(): Promise<void> {
  // @strip:rbac:start
  // Task 5 wires RBAC bootstrap seeding here.
  // @strip:rbac:end
  console.log("Database seed completed.");
}

seed()
  .catch((error: unknown) => {
    console.error("Database seed failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await getPool().end();
  });
