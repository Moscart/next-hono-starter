export type StripModule = "tenant" | "rbac";

export const STRIP_MODULES: readonly StripModule[] = ["tenant", "rbac"];

export interface StripManifest {
  module: StripModule;
  deletePaths: readonly string[];
  removeScripts: readonly string[];
}

export const STRIP_MANIFESTS: Record<StripModule, StripManifest> = {
  tenant: {
    module: "tenant",
    deletePaths: [
      "src/features/tenant",
      "src/server/modules/tenant",
      "src/server/middleware/tenant.middleware.ts",
      "src/db/schema/tenant.schema.ts",
      "src/shared/schemas/tenant.schema.ts",
      "src/app/(dashboard)/settings/members",
      "src/app/invite",
      "tests/server/tenant.test.ts",
    ],
    removeScripts: ["strip:tenant"],
  },
  rbac: {
    module: "rbac",
    deletePaths: [
      "src/features/rbac",
      "src/server/modules/rbac",
      "src/server/middleware/rbac.middleware.ts",
      "src/db/schema/rbac.schema.ts",
      "src/shared/permissions.ts",
      "src/shared/schemas/rbac.schema.ts",
      "src/config/features.ts",
      "src/app/(dashboard)/settings/roles",
      "tests/config/permissions.test.ts",
      "tests/server/rbac.test.ts",
      "tests/features/rbac-guard.test.ts",
    ],
    removeScripts: ["strip:rbac"],
  },
};

export const SETUP_CLEANUP_SCRIPTS = ["setup", "verify:strip"] as const;

export const ALL_STRIP_AND_SETUP_SCRIPTS = [
  "strip:tenant",
  "strip:rbac",
  ...SETUP_CLEANUP_SCRIPTS,
] as const;

export const SETUP_CLEANUP_PATHS = [
  "scripts",
  "tests/scripts",
  "tests/db/schema-and-strip.test.ts",
] as const;
