import { readFile } from "node:fs/promises";
import path from "node:path";
import { getTableColumns, getTableName } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  processMarkers,
  validateMarkers,
} from "../../scripts/lib/strip-engine";

const ROOT_DIR = path.resolve(process.cwd());

async function readWorkspaceFile(relPath: string): Promise<string> {
  return readFile(path.join(ROOT_DIR, relPath), "utf8");
}

describe("lazy database connection and build-time env safety", () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
    const globalForDb = globalThis as unknown as {
      __nextHonoPgPool?: unknown;
      __nextHonoDrizzleDb?: unknown;
    };
    delete globalForDb.__nextHonoPgPool;
    delete globalForDb.__nextHonoDrizzleDb;
    vi.resetModules();
  });

  it("imports @/db without DATABASE_URL during Next.js production build without throwing", async () => {
    delete process.env.DATABASE_URL;
    delete process.env.BETTER_AUTH_SECRET;
    process.env.NEXT_PHASE = "phase-production-build";
    vi.resetModules();

    const dbModule = await import("@/db");
    expect(dbModule.db).toBeDefined();
    expect(dbModule.getDb).toBeTypeOf("function");
    expect(dbModule.getPool).toBeTypeOf("function");
    expect(dbModule.schema).toBeDefined();
  });

  it("imports @/db without DATABASE_URL when SKIP_ENV_VALIDATION=1 or even before runtime config", async () => {
    delete process.env.DATABASE_URL;
    delete process.env.BETTER_AUTH_SECRET;
    process.env.SKIP_ENV_VALIDATION = "1";
    vi.resetModules();

    const dbModule = await import("@/db");
    expect(dbModule.db).toBeDefined();
    expect(() => dbModule.getPool()).toThrow(/DATABASE_URL/);
    expect(() => dbModule.getDb()).toThrow(/DATABASE_URL/);
  });

  it("throws when getDb() or db proxy is accessed at runtime without DATABASE_URL", async () => {
    delete process.env.DATABASE_URL;
    delete process.env.NEXT_PHASE;
    delete process.env.SKIP_ENV_VALIDATION;
    vi.resetModules();

    const dbModule = await import("@/db");
    expect(() => dbModule.getDb()).toThrow();
    expect(() => dbModule.db.select).toThrow();
  });

  it("lazily creates singleton Pool and Drizzle db when DATABASE_URL is configured", async () => {
    process.env.DATABASE_URL =
      "postgresql://postgres:postgres@localhost:5432/next_hono_starter";
    process.env.BETTER_AUTH_SECRET = "test-secret-with-enough-length-1234";
    vi.resetModules();

    const dbModule = await import("@/db");
    const poolA = dbModule.getPool();
    const poolB = dbModule.getPool();
    expect(poolA).toBe(poolB);

    const dbA = dbModule.getDb();
    const dbB = dbModule.getDb();
    expect(dbA).toBe(dbB);
    expect(dbModule.db.select).toBeTypeOf("function");
    expect(dbModule.db.query.users).toBeDefined();

    await poolA.end();
  });
});

describe("database schema exports and Better Auth compatibility", () => {
  it("exports plural Better Auth tables and expected columns from @/db/schema", async () => {
    const schemaMod = await import("@/db/schema");

    expect(getTableName(schemaMod.users)).toBe("users");
    expect(getTableName(schemaMod.sessions)).toBe("sessions");
    expect(getTableName(schemaMod.accounts)).toBe("accounts");
    expect(getTableName(schemaMod.verifications)).toBe("verifications");

    expect(Object.keys(getTableColumns(schemaMod.users))).toEqual(
      expect.arrayContaining([
        "id",
        "name",
        "email",
        "emailVerified",
        "image",
        "createdAt",
        "updatedAt",
      ]),
    );
    expect(Object.keys(getTableColumns(schemaMod.sessions))).toEqual(
      expect.arrayContaining([
        "id",
        "expiresAt",
        "token",
        "createdAt",
        "updatedAt",
        "ipAddress",
        "userAgent",
        "userId",
      ]),
    );
    expect(Object.keys(getTableColumns(schemaMod.accounts))).toEqual(
      expect.arrayContaining([
        "id",
        "accountId",
        "providerId",
        "userId",
        "accessToken",
        "refreshToken",
        "idToken",
        "accessTokenExpiresAt",
        "refreshTokenExpiresAt",
        "scope",
        "password",
        "createdAt",
        "updatedAt",
      ]),
    );
    expect(Object.keys(getTableColumns(schemaMod.verifications))).toEqual(
      expect.arrayContaining([
        "id",
        "identifier",
        "value",
        "expiresAt",
        "createdAt",
        "updatedAt",
      ]),
    );

    expect(schemaMod.usersRelations).toBeDefined();
    expect(schemaMod.sessionsRelations).toBeDefined();
    expect(schemaMod.accountsRelations).toBeDefined();
    expect(schemaMod.schema.users).toBe(schemaMod.users);
  });

  // @strip:tenant:start
  it("exports multi-tenant tables and relations", async () => {
    const schemaMod = await import("@/db/schema");

    expect(getTableName(schemaMod.tenants)).toBe("tenants");
    expect(getTableName(schemaMod.tenantMembers)).toBe("tenant_members");
    expect(getTableName(schemaMod.tenantInvitations)).toBe(
      "tenant_invitations",
    );

    expect(Object.keys(getTableColumns(schemaMod.tenants))).toEqual(
      expect.arrayContaining([
        "id",
        "name",
        "slug",
        "createdByUserId",
        "createdAt",
        "updatedAt",
      ]),
    );
    expect(Object.keys(getTableColumns(schemaMod.tenantMembers))).toEqual(
      expect.arrayContaining(["id", "tenantId", "userId", "role", "createdAt"]),
    );
    expect(Object.keys(getTableColumns(schemaMod.tenantInvitations))).toEqual(
      expect.arrayContaining([
        "id",
        "tenantId",
        "email",
        "token",
        "invitedByUserId",
        "expiresAt",
        "acceptedAt",
        "createdAt",
      ]),
    );
    expect(schemaMod.tenantsRelations).toBeDefined();
    expect(schemaMod.tenantMembersRelations).toBeDefined();
    expect(schemaMod.tenantInvitationsRelations).toBeDefined();
  });
  // @strip:tenant:end

  // @strip:rbac:start
  it("exports RBAC tables and relations", async () => {
    const schemaMod = await import("@/db/schema");

    expect(getTableName(schemaMod.roles)).toBe("roles");
    expect(getTableName(schemaMod.rolePermissions)).toBe("role_permissions");
    expect(getTableName(schemaMod.userRoles)).toBe("user_roles");

    expect(Object.keys(getTableColumns(schemaMod.roles))).toEqual(
      expect.arrayContaining([
        "id",
        "name",
        "slug",
        "description",
        "isSystem",
        "createdAt",
        "updatedAt",
      ]),
    );
    expect(Object.keys(getTableColumns(schemaMod.rolePermissions))).toEqual(
      expect.arrayContaining(["roleId", "permission"]),
    );
    expect(Object.keys(getTableColumns(schemaMod.userRoles))).toEqual(
      expect.arrayContaining(["userId", "roleId", "assignedAt"]),
    );
    expect(schemaMod.rolesRelations).toBeDefined();
    expect(schemaMod.rolePermissionsRelations).toBeDefined();
    expect(schemaMod.userRolesRelations).toBeDefined();
  });
  // @strip:rbac:end
});

describe("database strip marker integrity and transformations", () => {
  it("validates @strip markers across core db files without nesting", async () => {
    const corePaths = [
      "src/db/schema/auth.schema.ts",
      "src/db/schema/index.ts",
      "src/db/index.ts",
      "src/db/seed.ts",
    ];

    for (const relPath of corePaths) {
      const content = await readWorkspaceFile(relPath);
      expect(() => validateMarkers(content, relPath)).not.toThrow();
    }
  });

  // @strip:rbac:start
  it("validates rbac.schema.ts markers and strips tenant cleanly into global RBAC schema", async () => {
    const relPath = "src/db/schema/rbac.schema.ts";
    const raw = await readWorkspaceFile(relPath);
    expect(() => validateMarkers(raw, relPath)).not.toThrow();

    const stripped = processMarkers(raw, "tenant", relPath);
    expect(() => validateMarkers(stripped, relPath)).not.toThrow();

    expect(stripped).not.toContain("./tenant.schema");
    expect(stripped).not.toContain("tenantId");
    expect(stripped).not.toContain("tenants");
    expect(stripped).not.toContain("@strip:tenant");
    expect(stripped).toContain('uniqueIndex("roles_slug_uidx").on(table.slug)');
    expect(stripped).toMatch(
      /primaryKey\(\{\s*columns:\s*\[table\.userId,\s*table\.roleId\],?\s*\}\)/,
    );
    expect(stripped).toContain(
      "export const rolesRelations = relations(roles, ({ many }) => ({",
    );
  });
  // @strip:rbac:end

  // @strip:tenant:start
  it("validates tenant.schema.ts markers and strips rbac cleanly into Mode 2 tenant schema", async () => {
    const relPath = "src/db/schema/tenant.schema.ts";
    const raw = await readWorkspaceFile(relPath);
    expect(() => validateMarkers(raw, relPath)).not.toThrow();

    const stripped = processMarkers(raw, "rbac", relPath);
    expect(() => validateMarkers(stripped, relPath)).not.toThrow();

    expect(stripped).not.toContain("./rbac.schema");
    expect(stripped).not.toContain("rbacRoleId");
    expect(stripped).not.toContain("@strip:rbac");
    expect(stripped).toContain(
      'export type TenantMemberRole = "owner" | "admin" | "member";',
    );
    expect(stripped).toContain(
      'memberRole: text("member_role").$type<"admin" | "member">().notNull().default("member"),',
    );
  });
  // @strip:tenant:end

  it("strips tenant and rbac cleanly from schema/index.ts and seed.ts", async () => {
    const indexRaw = await readWorkspaceFile("src/db/schema/index.ts");
    const indexNoTenant = processMarkers(
      indexRaw,
      "tenant",
      "src/db/schema/index.ts",
    );
    expect(indexNoTenant).not.toContain("tenant.schema");
    expect(indexNoTenant).toContain("auth.schema");

    const indexNoRbac = processMarkers(
      indexRaw,
      "rbac",
      "src/db/schema/index.ts",
    );
    expect(indexNoRbac).not.toContain("rbac.schema");
    expect(indexNoRbac).toContain("auth.schema");

    const indexCore = processMarkers(
      indexNoTenant,
      "rbac",
      "src/db/schema/index.ts",
    );
    expect(indexCore).not.toContain("tenant.schema");
    expect(indexCore).not.toContain("rbac.schema");
    expect(indexCore).not.toContain("@strip:");

    const seedRaw = await readWorkspaceFile("src/db/seed.ts");
    const seedNoRbac = processMarkers(seedRaw, "rbac", "src/db/seed.ts");
    expect(seedNoRbac).not.toContain("@strip:rbac");
    expect(seedNoRbac).toContain("getPool().end()");
  });
});
