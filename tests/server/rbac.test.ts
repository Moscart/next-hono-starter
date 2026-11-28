import { Hono } from "hono";
import { hc } from "hono/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { closePool, hasPool } from "@/db";
import { app, type AppType } from "@/server/app";
import { handleAppError } from "@/server/errors";
import {
  requirePermission,
  requireRbacEnabled,
} from "@/server/middleware/rbac.middleware";
import { createAuthRoutes } from "@/server/modules/auth/auth.routes";
import {
  bootstrapGlobalUser as bootstrapGlobalUserHook,
  ensureGlobalSystemRoles as ensureGlobalSystemRolesHook,
} from "@/server/modules/rbac/rbac.bootstrap";
import type {
  CreateRoleRepoInput,
  RbacRepository,
  RoleRecord,
  RoleSummary,
  RoleWithPermissions,
  UpdateRoleRepoInput,
  UserRoleAssignment,
} from "@/server/modules/rbac/rbac.repository";
import { createRbacRoutes } from "@/server/modules/rbac/rbac.routes";
import {
  createRbacService,
  GLOBAL_ADMIN_PERMISSIONS,
  GLOBAL_MEMBER_PERMISSIONS,
} from "@/server/modules/rbac/rbac.service";
import type { AppEnv } from "@/server/types";
import type { Permission } from "@/shared/permissions";
import type { AuthSession, AuthUser } from "@/shared/types/auth";

interface InMemoryUser {
  id: string;
  name: string;
  email: string;
  image: string | null;
}

// @strip:tenant:start
interface InMemoryMembership {
  id: string;
  tenantId: string;
  userId: string;
  role: "owner" | "member";
}
// @strip:tenant:end

interface InMemoryRbacStore {
  users: InMemoryUser[];
  roles: RoleWithPermissions[];
  // @strip:tenant:start
  memberships: InMemoryMembership[];
  userRoles: Array<{ userId: string; roleId: string; tenantId: string }>;
  // @strip:tenant:fallback
  // userRoles: Array<{ userId: string; roleId: string }>;
  // @strip:tenant:end
}

function toRoleSummary(role: RoleRecord): RoleSummary {
  return {
    id: role.id,
    name: role.name,
    slug: role.slug,
    isSystem: role.isSystem,
  };
}

function createInMemoryRbacRepository(
  seed: Partial<InMemoryRbacStore> = {},
): RbacRepository & { store: InMemoryRbacStore } {
  let seq = 1;
  let bootstrapQueue: Promise<void> = Promise.resolve();
  const store: InMemoryRbacStore = {
    users: [...(seed.users ?? [])],
    roles: [...(seed.roles ?? [])],
    // @strip:tenant:start
    memberships: [...(seed.memberships ?? [])],
    // @strip:tenant:end
    userRoles: [...(seed.userRoles ?? [])],
  };

  // @strip:tenant:start
  const matchesScope = (role: RoleWithPermissions, tenantId?: string) =>
    tenantId === undefined ? true : role.tenantId === tenantId;
  // @strip:tenant:fallback
  // const matchesScope = (role: RoleWithPermissions, tenantId?: string) => {
  //   void role;
  //   void tenantId;
  //   return true;
  // };
  // @strip:tenant:end

  const repo: RbacRepository & { store: InMemoryRbacStore } = {
    store,

    async getUserPermissions(userId, tenantId) {
      // @strip:tenant:start
      const assignedRoleIds = new Set(
        store.userRoles
          .filter(
            (ur) =>
              ur.userId === userId &&
              (tenantId === undefined || ur.tenantId === tenantId),
          )
          .map((ur) => ur.roleId),
      );
      // @strip:tenant:fallback
      // void tenantId;
      // const assignedRoleIds = new Set(
      //   store.userRoles
      //     .filter((ur) => ur.userId === userId)
      //     .map((ur) => ur.roleId),
      // );
      // @strip:tenant:end

      const perms = new Set<Permission>();
      for (const role of store.roles) {
        if (assignedRoleIds.has(role.id) && matchesScope(role, tenantId)) {
          for (const permission of role.permissions) {
            perms.add(permission);
          }
        }
      }
      return Array.from(perms);
    },

    async getUserRoles(userId, tenantId) {
      // @strip:tenant:start
      const assignedRoleIds = new Set(
        store.userRoles
          .filter(
            (ur) =>
              ur.userId === userId &&
              (tenantId === undefined || ur.tenantId === tenantId),
          )
          .map((ur) => ur.roleId),
      );
      // @strip:tenant:fallback
      // void tenantId;
      // const assignedRoleIds = new Set(
      //   store.userRoles
      //     .filter((ur) => ur.userId === userId)
      //     .map((ur) => ur.roleId),
      // );
      // @strip:tenant:end

      return store.roles
        .filter((r) => assignedRoleIds.has(r.id) && matchesScope(r, tenantId))
        .map(toRoleSummary);
    },

    async listRoles(tenantId) {
      return store.roles.filter((role) => matchesScope(role, tenantId));
    },

    async findRoleById(roleId, tenantId) {
      return (
        store.roles.find(
          (role) => role.id === roleId && matchesScope(role, tenantId),
        ) ?? null
      );
    },

    async findRoleBySlug(slug, tenantId) {
      return (
        store.roles.find(
          (role) => role.slug === slug && matchesScope(role, tenantId),
        ) ?? null
      );
    },

    async findRolesByIds(roleIds, tenantId) {
      const idSet = new Set(roleIds);
      return store.roles.filter(
        (role) => idSet.has(role.id) && matchesScope(role, tenantId),
      );
    },

    async createRole(input: CreateRoleRepoInput) {
      const now = new Date();
      const created: RoleWithPermissions = {
        id: `role_${seq++}`,
        // @strip:tenant:start
        tenantId: input.tenantId ?? "global",
        // @strip:tenant:end
        name: input.name,
        slug: input.slug,
        description: input.description,
        isSystem: input.isSystem ?? false,
        permissions: [...input.permissions],
        createdAt: now,
        updatedAt: now,
      };
      store.roles.push(created);
      return created;
    },

    async ensureSystemRole(input: CreateRoleRepoInput) {
      // @strip:tenant:start
      const scopeTenantId = input.tenantId;
      // @strip:tenant:fallback
      // const scopeTenantId = undefined;
      // @strip:tenant:end
      const existing = store.roles.find(
        (role) => role.slug === input.slug && matchesScope(role, scopeTenantId),
      );
      if (existing) {
        return existing;
      }
      return repo.createRole(input);
    },

    async updateRole(roleId, input: UpdateRoleRepoInput, tenantId) {
      const target = store.roles.find(
        (role) => role.id === roleId && matchesScope(role, tenantId),
      );
      if (!target) {
        return null;
      }

      if (input.name !== undefined) target.name = input.name;
      if (input.slug !== undefined) target.slug = input.slug;
      if (input.description !== undefined)
        target.description = input.description;
      if (input.permissions !== undefined)
        target.permissions = [...input.permissions];
      target.updatedAt = new Date();
      return target;
    },

    async deleteRole(roleId, tenantId) {
      const index = store.roles.findIndex(
        (role) => role.id === roleId && matchesScope(role, tenantId),
      );
      if (index === -1) {
        return false;
      }
      store.roles.splice(index, 1);
      store.userRoles = store.userRoles.filter((ur) => ur.roleId !== roleId);
      return true;
    },

    async replaceUserRoles(userId, roleIds, tenantId) {
      // @strip:tenant:start
      const resolvedTenantId = tenantId ?? "global";
      store.userRoles = store.userRoles.filter(
        (ur) => !(ur.userId === userId && ur.tenantId === resolvedTenantId),
      );
      for (const roleId of roleIds) {
        store.userRoles.push({ userId, roleId, tenantId: resolvedTenantId });
      }
      // @strip:tenant:fallback
      // void tenantId;
      // store.userRoles = store.userRoles.filter((ur) => ur.userId !== userId);
      // for (const roleId of roleIds) {
      //   store.userRoles.push({ userId, roleId });
      // }
      // @strip:tenant:end
    },

    async assignUserRole(userId, roleId, tenantId) {
      // @strip:tenant:start
      const resolvedTenantId = tenantId ?? "global";
      const exists = store.userRoles.some(
        (ur) =>
          ur.userId === userId &&
          ur.roleId === roleId &&
          ur.tenantId === resolvedTenantId,
      );
      if (!exists) {
        store.userRoles.push({ userId, roleId, tenantId: resolvedTenantId });
      }
      // @strip:tenant:fallback
      // void tenantId;
      // const exists = store.userRoles.some(
      //   (ur) => ur.userId === userId && ur.roleId === roleId,
      // );
      // if (!exists) {
      //   store.userRoles.push({ userId, roleId });
      // }
      // @strip:tenant:end
    },

    async assignBootstrapGlobalRole(userId, adminRoleId, memberRoleId) {
      let resultRole: "admin" | "member" = "member";
      const run = bootstrapQueue.then(async () => {
        // Yield a microtask inside the serialized lock to simulate concurrent DB transactions
        await Promise.resolve();
        const existingAdmin = store.userRoles.find(
          (ur) => ur.roleId === adminRoleId,
        );
        const shouldAssignAdmin =
          !existingAdmin || existingAdmin.userId === userId;
        resultRole = shouldAssignAdmin ? "admin" : "member";
        const targetRoleId = shouldAssignAdmin ? adminRoleId : memberRoleId;
        // @strip:tenant:start
        await repo.assignUserRole(userId, targetRoleId, "global");
        // @strip:tenant:fallback
        // await repo.assignUserRole(userId, targetRoleId);
        // @strip:tenant:end
      });
      bootstrapQueue = run.catch(() => undefined);
      await run;
      return resultRole;
    },

    async userExists(userId) {
      return store.users.some((u) => u.id === userId);
    },

    async countUsers() {
      return store.users.length;
    },

    // @strip:tenant:start
    async listTenantMemberAssignments(tenantId) {
      const members = store.memberships.filter((m) => m.tenantId === tenantId);
      return members.map((member): UserRoleAssignment => {
        const user = store.users.find((u) => u.id === member.userId) ?? {
          id: member.userId,
          name: "Unknown",
          email: "unknown@example.com",
          image: null,
        };
        const roleIds = new Set(
          store.userRoles
            .filter(
              (ur) => ur.userId === member.userId && ur.tenantId === tenantId,
            )
            .map((ur) => ur.roleId),
        );
        return {
          user,
          membershipRole: member.role,
          roles: store.roles
            .filter((r) => r.tenantId === tenantId && roleIds.has(r.id))
            .map(toRoleSummary),
        };
      });
    },

    async findTenantMembership(userId, tenantId) {
      return (
        store.memberships.find(
          (m) => m.userId === userId && m.tenantId === tenantId,
        ) ?? null
      );
    },

    async listUserMemberships(userId) {
      return store.memberships.filter((m) => m.userId === userId);
    },
    // @strip:tenant:fallback
    // async listGlobalUserAssignments() {
    //   return store.users.map((user): UserRoleAssignment => {
    //     const roleIds = new Set(
    //       store.userRoles
    //         .filter((ur) => ur.userId === user.id)
    //         .map((ur) => ur.roleId),
    //     );
    //     return {
    //       user,
    //       roles: store.roles
    //         .filter((r) => roleIds.has(r.id))
    //         .map(toRoleSummary),
    //     };
    //   });
    // },
    // @strip:tenant:end
  };

  return repo;
}

function makeTestUser(id: string, name: string, email: string): AuthUser {
  return { id, name, email, image: null };
}

function makeTestSession(userId: string): AuthSession {
  return {
    id: `sess_${userId}`,
    userId,
    expiresAt: new Date("2030-01-01T00:00:00.000Z"),
  };
}

describe("Task 5: Hybrid RBAC backend module, middleware & guards", () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  describe("requirePermission & requireRbacEnabled middleware (Review Focus #4)", () => {
    it("rejects unauthenticated requests with 401 UNAUTHORIZED", async () => {
      const testApp = new Hono<AppEnv>()
        .onError(handleAppError)
        .use("*", async (c, next) => {
          c.set("user", null);
          c.set("session", null);
          await next();
        })
        .get("/roles", requirePermission("role:read"), (c) =>
          c.json({ ok: true }),
        );

      const res = await testApp.request("/roles");
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({
        error: {
          code: "UNAUTHORIZED",
          message: "Authentication required",
        },
      });
    });

    // @strip:tenant:start
    it("allows tenant owner, allows holder of DB permission, and rejects missing permission with 403", async () => {
      const testApp = new Hono<AppEnv>()
        .onError(handleAppError)
        .use("*", async (c, next) => {
          const roleHeader = c.req.header("x-role");
          const userId = c.req.header("x-user-id") ?? "u_member";
          c.set(
            "user",
            makeTestUser(userId, "Member", `${userId}@example.com`),
          );
          c.set("session", makeTestSession(userId));
          if (c.req.header("x-no-tenant") !== "1") {
            c.set("tenant", {
              id: "t_1",
              name: "Acme",
              slug: "acme",
              createdByUserId: "u_owner",
            });
            if (roleHeader === "owner" || roleHeader === "member") {
              c.set("membership", {
                id: `m_${userId}`,
                tenantId: "t_1",
                userId,
                role: roleHeader,
              });
            } else {
              c.set("membership", null);
            }
          } else {
            c.set("tenant", null);
            c.set("membership", null);
          }
          await next();
        })
        .get(
          "/roles",
          requirePermission("role:read", {
            getUserPermissions: async (userId) =>
              userId === "u_allowed" ? ["role:read"] : [],
          }),
          (c) => c.json({ ok: true }),
        );

      const noTenantRes = await testApp.request("/roles", {
        headers: { "x-no-tenant": "1" },
      });
      expect(noTenantRes.status).toBe(400);

      const noMemberRes = await testApp.request("/roles", {
        headers: { "x-role": "none" },
      });
      expect(noMemberRes.status).toBe(403);

      const ownerRes = await testApp.request("/roles", {
        headers: { "x-user-id": "u_owner", "x-role": "owner" },
      });
      expect(ownerRes.status).toBe(200);

      const allowedMemberRes = await testApp.request("/roles", {
        headers: { "x-user-id": "u_allowed", "x-role": "member" },
      });
      expect(allowedMemberRes.status).toBe(200);

      const deniedMemberRes = await testApp.request("/roles", {
        headers: { "x-user-id": "u_denied", "x-role": "member" },
      });
      expect(deniedMemberRes.status).toBe(403);
    });

    it("enforces fallbackTenantRoles on tenant routes, passes through global routes, and returns 403 RBAC_DISABLED on /api/rbac/roles when RBAC_ENABLED=false", async () => {
      process.env.RBAC_ENABLED = "false";

      const testApp = new Hono<AppEnv>()
        .basePath("/api")
        .onError(handleAppError)
        .use("*", async (c, next) => {
          const role =
            (c.req.header("x-role") as "owner" | "member" | undefined) ??
            "member";
          c.set("user", makeTestUser("u_1", "User 1", "u1@example.com"));
          c.set("session", makeTestSession("u_1"));
          c.set("tenant", {
            id: "t_1",
            name: "Acme",
            slug: "acme",
            createdByUserId: "u_owner",
          });
          c.set("membership", {
            id: "m_1",
            tenantId: "t_1",
            userId: "u_1",
            role,
          });
          await next();
        })
        .delete(
          "/tenant-mutation",
          requirePermission("tenant:delete", {
            fallbackTenantRoles: ["owner"],
          }),
          (c) => c.json({ deleted: true }),
        )
        .get(
          "/tenant-read",
          requirePermission("member:read", {
            fallbackTenantRoles: ["owner", "member"],
          }),
          (c) => c.json({ ok: true }),
        )
        .get(
          "/global-route",
          requirePermission("role:manage", { tenantScoped: false }),
          (c) => c.json({ ok: true }),
        )
        .route("/rbac", createRbacRoutes());

      const memberMutRes = await testApp.request("/api/tenant-mutation", {
        method: "DELETE",
        headers: { "x-role": "member" },
      });
      expect(memberMutRes.status).toBe(403);

      const ownerMutRes = await testApp.request("/api/tenant-mutation", {
        method: "DELETE",
        headers: { "x-role": "owner" },
      });
      expect(ownerMutRes.status).toBe(200);

      const memberReadRes = await testApp.request("/api/tenant-read", {
        headers: { "x-role": "member" },
      });
      expect(memberReadRes.status).toBe(200);

      const globalRes = await testApp.request("/api/global-route", {
        headers: { "x-role": "member" },
      });
      expect(globalRes.status).toBe(200);

      const rbacRes = await testApp.request("/api/rbac/roles", {
        headers: { "x-role": "owner" },
      });
      expect(rbacRes.status).toBe(403);
      expect(await rbacRes.json()).toEqual({
        error: {
          code: "RBAC_DISABLED",
          message: expect.any(String),
        },
      });
    });
    // @strip:tenant:fallback
    // it("checks DB permissions in global mode and passes through global routes while returning 403 RBAC_DISABLED on /api/rbac/roles when RBAC_ENABLED=false", async () => {
    //   const testApp = new Hono<AppEnv>()
    //     .basePath("/api")
    //     .onError(handleAppError)
    //     .use("*", async (c, next) => {
    //       const userId = c.req.header("x-user-id") ?? "u_denied";
    //       c.set("user", makeTestUser(userId, "User", `${userId}@example.com`));
    //       c.set("session", makeTestSession(userId));
    //       await next();
    //     })
    //     .get(
    //       "/global-protected",
    //       requirePermission("role:read", {
    //         getUserPermissions: async (userId) =>
    //           userId === "u_allowed" ? ["role:read"] : [],
    //       }),
    //       (c) => c.json({ ok: true }),
    //     )
    //     .route("/rbac", createRbacRoutes());
    //
    //   expect((await testApp.request("/api/global-protected")).status).toBe(403);
    //   expect(
    //     (
    //       await testApp.request("/api/global-protected", {
    //         headers: { "x-user-id": "u_allowed" },
    //       })
    //     ).status,
    //   ).toBe(200);
    //
    //   process.env.RBAC_ENABLED = "false";
    //   expect((await testApp.request("/api/global-protected")).status).toBe(200);
    //   const rbacRes = await testApp.request("/api/rbac/roles");
    //   expect(rbacRes.status).toBe(403);
    //   expect(await rbacRes.json()).toEqual({
    //     error: {
    //       code: "RBAC_DISABLED",
    //       message: expect.any(String),
    //     },
    //   });
    // });
    // @strip:tenant:end

    it("mounts /api/rbac/* in main app and enforces requireRbacEnabled()", async () => {
      const unauthRes = await app.request("/api/rbac/roles");
      expect(unauthRes.status).toBe(401);

      process.env.RBAC_ENABLED = "false";
      const guardApp = new Hono<AppEnv>()
        .onError(handleAppError)
        .use("*", requireRbacEnabled())
        .get("/test", (c) => c.json({ ok: true }));

      const disabledRes = await guardApp.request("/test");
      expect(disabledRes.status).toBe(403);
      expect(await disabledRes.json()).toEqual({
        error: {
          code: "RBAC_DISABLED",
          message: expect.any(String),
        },
      });
    });
  });

  describe("Privilege-escalation guard & system role protection (Review Focus #3)", () => {
    // @strip:tenant:start
    it("blocks non-owner with role:manage lacking tenant:delete from granting tenant:delete or modifying owner roles (403 PRIVILEGE_ESCALATION)", async () => {
      const repo = createInMemoryRbacRepository({
        users: [
          {
            id: "u_owner",
            name: "Owner",
            email: "owner@example.com",
            image: null,
          },
          {
            id: "u_manager",
            name: "Manager",
            email: "manager@example.com",
            image: null,
          },
          {
            id: "u_member",
            name: "Member",
            email: "member@example.com",
            image: null,
          },
        ],
        memberships: [
          { id: "m_1", tenantId: "t_1", userId: "u_owner", role: "owner" },
          { id: "m_2", tenantId: "t_1", userId: "u_manager", role: "member" },
          { id: "m_3", tenantId: "t_1", userId: "u_member", role: "member" },
        ],
      });

      const service = createRbacService(repo);
      const { adminRole, memberRole } =
        await service.seedDefaultTenantRoles("t_1");

      // Manager gets seeded Admin role (has role:manage & user_role:assign, lacks tenant:delete)
      await repo.assignUserRole("u_manager", adminRole.id, "t_1");
      expect(adminRole.permissions).not.toContain("tenant:delete");
      expect(adminRole.permissions).toHaveLength(8);
      expect(memberRole.permissions).toEqual([
        "member:read",
        "role:read",
        "user:read",
      ]);

      const testApp = new Hono<AppEnv>()
        .basePath("/api")
        .onError(handleAppError)
        .use("*", async (c, next) => {
          const actorId = c.req.header("x-actor-id") ?? "u_manager";
          const isOwnerActor = actorId === "u_owner";
          c.set(
            "user",
            makeTestUser(actorId, "Actor", `${actorId}@example.com`),
          );
          c.set("session", makeTestSession(actorId));
          c.set("tenant", {
            id: "t_1",
            name: "Acme",
            slug: "acme",
            createdByUserId: "u_owner",
          });
          c.set("membership", {
            id: `m_${actorId}`,
            tenantId: "t_1",
            userId: actorId,
            role: isOwnerActor ? "owner" : "member",
          });
          await next();
        })
        .route("/rbac", createRbacRoutes({ service }));

      // 1. Non-owner creating role with tenant:delete -> 403 PRIVILEGE_ESCALATION
      const createEscRes = await testApp.request("/api/rbac/roles", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-actor-id": "u_manager",
        },
        body: JSON.stringify({
          name: "Super Role",
          permissions: ["role:read", "tenant:delete"],
        }),
      });
      expect(createEscRes.status).toBe(403);
      expect(await createEscRes.json()).toEqual({
        error: {
          code: "PRIVILEGE_ESCALATION",
          message: expect.any(String),
          details: expect.any(Object),
        },
      });

      // 2. Non-owner creating allowed role deduplicates permissions
      const createOkRes = await testApp.request("/api/rbac/roles", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-actor-id": "u_manager",
        },
        body: JSON.stringify({
          name: "Auditor",
          permissions: ["role:read", "role:read", "user:read"],
        }),
      });
      expect(createOkRes.status).toBe(201);
      const createdBody = (await createOkRes.json()) as {
        role: RoleWithPermissions;
      };
      expect(createdBody.role.permissions).toEqual(["role:read", "user:read"]);

      // 3. Non-owner updating role to grant tenant:delete -> 403 PRIVILEGE_ESCALATION
      const updateEscRes = await testApp.request(
        `/api/rbac/roles/${createdBody.role.id}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            "x-actor-id": "u_manager",
          },
          body: JSON.stringify({
            permissions: ["role:read", "tenant:delete"],
          }),
        },
      );
      expect(updateEscRes.status).toBe(403);
      expect(await updateEscRes.json()).toEqual({
        error: {
          code: "PRIVILEGE_ESCALATION",
          message: expect.any(String),
          details: expect.any(Object),
        },
      });

      // 4. Owner creating role with tenant:delete succeeds, then non-owner cannot assign it
      const ownerCreateRes = await testApp.request("/api/rbac/roles", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-actor-id": "u_owner",
        },
        body: JSON.stringify({
          name: "Workspace Deleter",
          permissions: ["tenant:delete"],
        }),
      });
      expect(ownerCreateRes.status).toBe(201);
      const deleterBody = (await ownerCreateRes.json()) as {
        role: RoleWithPermissions;
      };

      const assignEscRes = await testApp.request(
        "/api/rbac/assignments/u_member",
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            "x-actor-id": "u_manager",
          },
          body: JSON.stringify({
            roleIds: [deleterBody.role.id],
          }),
        },
      );
      expect(assignEscRes.status).toBe(403);
      expect(
        (await assignEscRes.json()) as { error: { code: string } },
      ).toMatchObject({
        error: { code: "PRIVILEGE_ESCALATION" },
      });

      // 5. Non-owner modifying tenant owner's roles -> 403 PRIVILEGE_ESCALATION
      const modifyOwnerRes = await testApp.request(
        "/api/rbac/assignments/u_owner",
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            "x-actor-id": "u_manager",
          },
          body: JSON.stringify({
            roleIds: [memberRole.id],
          }),
        },
      );
      expect(modifyOwnerRes.status).toBe(403);
      expect(
        (await modifyOwnerRes.json()) as { error: { code: string } },
      ).toMatchObject({
        error: { code: "PRIVILEGE_ESCALATION" },
      });

      // 6. Non-owner assigning allowed role to member succeeds and lists tenant-only assignments
      const assignOkRes = await testApp.request(
        "/api/rbac/assignments/u_member",
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            "x-actor-id": "u_manager",
          },
          body: JSON.stringify({
            roleIds: [memberRole.id, memberRole.id],
          }),
        },
      );
      expect(assignOkRes.status).toBe(200);
      const listAssignRes = await testApp.request("/api/rbac/assignments", {
        headers: { "x-actor-id": "u_manager" },
      });
      expect(listAssignRes.status).toBe(200);
      const assignBody = (await listAssignRes.json()) as {
        assignments: UserRoleAssignment[];
      };
      expect(assignBody.assignments).toHaveLength(3);
      expect(
        assignBody.assignments.find((a) => a.user.id === "u_member")?.roles,
      ).toEqual([
        expect.objectContaining({ id: memberRole.id, slug: "member" }),
      ]);
    });
    // @strip:tenant:end

    it("blocks privilege escalation on global permissions and blocks deleting system roles with 400 SYSTEM_ROLE_IMMUTABLE", async () => {
      const repo = createInMemoryRbacRepository({
        users: [
          {
            id: "u_role_mgr",
            name: "Role Manager",
            email: "mgr@example.com",
            image: null,
          },
          {
            id: "u_target",
            name: "Target",
            email: "target@example.com",
            image: null,
          },
        ],
        // @strip:tenant:start
        memberships: [
          { id: "m_1", tenantId: "t_1", userId: "u_role_mgr", role: "member" },
          { id: "m_2", tenantId: "t_1", userId: "u_target", role: "member" },
        ],
        // @strip:tenant:end
      });

      const service = createRbacService(repo);
      const managerOnlyRole = await repo.createRole({
        // @strip:tenant:start
        tenantId: "t_1",
        // @strip:tenant:end
        name: "Role Manager",
        slug: "role-manager",
        description: null,
        isSystem: false,
        permissions: ["role:read", "role:manage"],
      });
      const systemRole = await repo.createRole({
        // @strip:tenant:start
        tenantId: "t_1",
        // @strip:tenant:end
        name: "Admin",
        slug: "admin",
        description: "System admin",
        isSystem: true,
        permissions: [
          "role:read",
          "role:manage",
          "user:read",
          "user_role:assign",
        ],
      });

      await repo.assignUserRole(
        "u_role_mgr",
        managerOnlyRole.id,
        // @strip:tenant:start
        "t_1",
        // @strip:tenant:end
      );

      const testApp = new Hono<AppEnv>()
        .basePath("/api")
        .onError(handleAppError)
        .use("*", async (c, next) => {
          c.set(
            "user",
            makeTestUser("u_role_mgr", "Role Manager", "mgr@example.com"),
          );
          c.set("session", makeTestSession("u_role_mgr"));
          // @strip:tenant:start
          c.set("tenant", {
            id: "t_1",
            name: "Acme",
            slug: "acme",
            createdByUserId: "u_owner",
          });
          c.set("membership", {
            id: "m_1",
            tenantId: "t_1",
            userId: "u_role_mgr",
            role: "member",
          });
          // @strip:tenant:end
          await next();
        })
        .route("/rbac", createRbacRoutes({ service }));

      // Lacks user_role:assign -> cannot grant user_role:assign
      const escalateRes = await testApp.request("/api/rbac/roles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Elevated",
          permissions: ["role:read", "user_role:assign"],
        }),
      });
      expect(escalateRes.status).toBe(403);
      expect(
        (await escalateRes.json()) as { error: { code: string } },
      ).toMatchObject({
        error: { code: "PRIVILEGE_ESCALATION" },
      });

      // Deleting isSystem: true role -> 400 SYSTEM_ROLE_IMMUTABLE
      const deleteSystemRes = await testApp.request(
        `/api/rbac/roles/${systemRole.id}`,
        {
          method: "DELETE",
        },
      );
      expect(deleteSystemRes.status).toBe(400);
      expect(await deleteSystemRes.json()).toEqual({
        error: {
          code: "SYSTEM_ROLE_IMMUTABLE",
          message: expect.any(String),
        },
      });

      // Creating and deleting custom role succeeds
      const createCustomRes = await testApp.request("/api/rbac/roles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Viewer",
          permissions: ["role:read", "role:read"],
        }),
      });
      expect(createCustomRes.status).toBe(201);
      const customBody = (await createCustomRes.json()) as {
        role: RoleWithPermissions;
      };
      expect(customBody.role.permissions).toEqual(["role:read"]);

      const deleteCustomRes = await testApp.request(
        `/api/rbac/roles/${customBody.role.id}`,
        {
          method: "DELETE",
        },
      );
      expect(deleteCustomRes.status).toBe(200);

      // Duplicate role slug -> 409 ROLE_ALREADY_EXISTS
      const dupRes = await testApp.request("/api/rbac/roles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Admin",
          permissions: ["role:read"],
        }),
      });
      expect(dupRes.status).toBe(409);
      expect(
        (await dupRes.json()) as { error: { code: string } },
      ).toMatchObject({
        error: { code: "ROLE_ALREADY_EXISTS" },
      });

      // Invalid role payload -> 400 VALIDATION_ERROR via zodErrorHook
      const invalidPayloadRes = await testApp.request("/api/rbac/roles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "x",
          permissions: ["not:a:permission"],
        }),
      });
      expect(invalidPayloadRes.status).toBe(400);
      expect(
        (await invalidPayloadRes.json()) as { error: { code: string } },
      ).toMatchObject({
        error: { code: "VALIDATION_ERROR" },
      });

      // Non-existent role delete -> 404 ROLE_NOT_FOUND
      const missingDeleteRes = await testApp.request(
        "/api/rbac/roles/nonexistent_role",
        {
          method: "DELETE",
        },
      );
      expect(missingDeleteRes.status).toBe(404);
      expect(
        (await missingDeleteRes.json()) as { error: { code: string } },
      ).toMatchObject({
        error: { code: "ROLE_NOT_FOUND" },
      });

      // Invalid roleIds or missing target user in setUserRoles
      await expect(
        service.setUserRoles("u_target", ["nonexistent_role"], {
          userId: "u_owner_or_mgr",
          // @strip:tenant:start
          tenantId: "t_1",
          isOwner: true,
          // @strip:tenant:end
        }),
      ).rejects.toMatchObject({ status: 400, code: "INVALID_ROLE_IDS" });

      await expect(
        service.setUserRoles("u_unknown", [managerOnlyRole.id], {
          userId: "u_owner_or_mgr",
          // @strip:tenant:start
          tenantId: "t_1",
          isOwner: true,
          // @strip:tenant:end
        }),
      ).rejects.toMatchObject({
        status: 404,
      });
    });
  });

  describe("Mode 3 bootstrapGlobalUser & GET /api/me RBAC enrichment", () => {
    it("bootstrapGlobalUser assigns Admin to first user and Member to second user", async () => {
      const repo = createInMemoryRbacRepository();
      const service = createRbacService(repo);

      repo.store.users.push({
        id: "u_first",
        name: "First User",
        email: "first@example.com",
        image: null,
      });
      const firstAssigned = await service.bootstrapGlobalUser("u_first");
      expect(firstAssigned.slug).toBe("admin");
      expect(firstAssigned.isSystem).toBe(true);
      expect(firstAssigned.permissions).toEqual([...GLOBAL_ADMIN_PERMISSIONS]);
      expect(await service.getUserPermissions("u_first")).toEqual([
        ...GLOBAL_ADMIN_PERMISSIONS,
      ]);

      repo.store.users.push({
        id: "u_second",
        name: "Second User",
        email: "second@example.com",
        image: null,
      });
      const secondAssigned = await service.bootstrapGlobalUser("u_second");
      expect(secondAssigned.slug).toBe("member");
      expect(secondAssigned.isSystem).toBe(true);
      expect(secondAssigned.permissions).toEqual([
        ...GLOBAL_MEMBER_PERMISSIONS,
      ]);
      expect(await service.getUserPermissions("u_second")).toEqual([
        ...GLOBAL_MEMBER_PERMISSIONS,
      ]);
    });

    it("bootstrapGlobalUser assigns Admin to the first bootstrap and Member to the second even when 2 users already exist concurrently", async () => {
      const repo = createInMemoryRbacRepository({
        users: [
          {
            id: "u_concurrent_1",
            name: "Concurrent One",
            email: "c1@example.com",
            image: null,
          },
          {
            id: "u_concurrent_2",
            name: "Concurrent Two",
            email: "c2@example.com",
            image: null,
          },
        ],
      });
      const service = createRbacService(repo);

      expect(await repo.countUsers()).toBe(2);

      const [firstAssigned, secondAssigned] = await Promise.all([
        service.bootstrapGlobalUser("u_concurrent_1"),
        service.bootstrapGlobalUser("u_concurrent_2"),
      ]);

      expect(firstAssigned.slug).toBe("admin");
      expect(secondAssigned.slug).toBe("member");
      expect(await service.getUserPermissions("u_concurrent_1")).toEqual([
        ...GLOBAL_ADMIN_PERMISSIONS,
      ]);
      expect(await service.getUserPermissions("u_concurrent_2")).toEqual([
        ...GLOBAL_MEMBER_PERMISSIONS,
      ]);
    });

    it("rbac.bootstrap.ts executes no-op in Mode 1 and delegates to rbacService in Mode 3", async () => {
      // @strip:tenant:start
      delete process.env.DATABASE_URL;
      await expect(ensureGlobalSystemRolesHook()).resolves.toBeUndefined();
      await expect(bootstrapGlobalUserHook("u_1")).resolves.toBeUndefined();
      // @strip:tenant:fallback
      // expect(ensureGlobalSystemRolesHook).toBeTypeOf("function");
      // expect(bootstrapGlobalUserHook).toBeTypeOf("function");
      // @strip:tenant:end
    });

    it("enriches GET /api/me with { rbacEnabled, roles, permissions }", async () => {
      const repo = createInMemoryRbacRepository({
        users: [
          {
            id: "u_me",
            name: "Ada",
            email: "ada@example.com",
            image: null,
          },
        ],
        // @strip:tenant:start
        memberships: [
          { id: "m_1", tenantId: "t_1", userId: "u_me", role: "member" },
          { id: "m_2", tenantId: "t_2", userId: "u_me", role: "owner" },
        ],
        // @strip:tenant:end
      });

      const service = createRbacService(repo);
      // @strip:tenant:start
      const { memberRole } = await service.seedDefaultTenantRoles("t_1");
      await repo.assignUserRole("u_me", memberRole.id, "t_1");
      // @strip:tenant:fallback
      // const { adminRole } = await service.ensureGlobalSystemRoles();
      // await repo.assignUserRole("u_me", adminRole.id);
      // @strip:tenant:end

      const testApp = new Hono<AppEnv>()
        .basePath("/api")
        .onError(handleAppError)
        .use("*", async (c, next) => {
          c.set("user", makeTestUser("u_me", "Ada", "ada@example.com"));
          c.set("session", makeTestSession("u_me"));
          await next();
        })
        .route(
          "/",
          createAuthRoutes({
            // @strip:tenant:start
            getMeTenantState: async () => ({
              tenants: [],
              activeTenant: null,
              membership: null,
            }),
            // @strip:tenant:end
            getMeRbacState: service.getMeRbacState,
          }),
        );

      const res = await testApp.request("/api/me");
      expect(res.status).toBe(200);
      const body = (await res.json()) as {
        user: AuthUser;
        rbacEnabled: boolean;
        roles: RoleSummary[];
        permissions: Permission[];
      };
      expect(body.rbacEnabled).toBe(true);
      // @strip:tenant:start
      expect(body.roles).toEqual([
        {
          id: memberRole.id,
          name: "Member",
          slug: "member",
          isSystem: true,
        },
      ]);
      expect(body.permissions).toEqual([
        "member:read",
        "role:read",
        "user:read",
      ]);

      // Selecting second tenant where user is owner returns all permissions
      const ownerTenantRes = await testApp.request("/api/me", {
        headers: { "x-tenant-id": "t_2" },
      });
      expect(ownerTenantRes.status).toBe(200);
      const ownerBody = (await ownerTenantRes.json()) as {
        permissions: Permission[];
      };
      expect(ownerBody.permissions).toContain("tenant:delete");
      // @strip:tenant:fallback
      // expect(body.roles).toEqual([
      //   {
      //     id: adminRole.id,
      //     name: "Admin",
      //     slug: "admin",
      //     isSystem: true,
      //   },
      // ]);
      // expect(body.permissions).toEqual([...GLOBAL_ADMIN_PERMISSIONS]);
      // @strip:tenant:end

      // Disabled RBAC returns empty roles/permissions and rbacEnabled: false
      process.env.RBAC_ENABLED = "false";
      const disabledRes = await testApp.request("/api/me");
      expect(disabledRes.status).toBe(200);
      expect(await disabledRes.json()).toEqual({
        user: makeTestUser("u_me", "Ada", "ada@example.com"),
        // @strip:tenant:start
        tenants: [],
        activeTenant: null,
        membership: null,
        // @strip:tenant:end
        rbacEnabled: false,
        roles: [],
        permissions: [],
      });

      // Hono RPC client typing check for /api/rbac/roles & /api/me
      const rpcClient = hc<AppType>("http://localhost", {
        fetch: (input: RequestInfo | URL, init?: RequestInit) =>
          Promise.resolve(app.request(input, init)),
      });
      const rpcRbacRes = await rpcClient.api.rbac.roles.$get();
      expect(rpcRbacRes.status).toBe(401);
      const rpcMeRes = await rpcClient.api.me.$get();
      expect(rpcMeRes.status).toBe(401);
    });

    // @strip:tenant:start
    it("assignDefaultTenantMemberRole assigns preferred role or falls back to default Member role", async () => {
      const repo = createInMemoryRbacRepository();
      const service = createRbacService(repo);
      const { adminRole } = await service.seedDefaultTenantRoles("t_1");

      const preferred = await service.assignDefaultTenantMemberRole(
        "u_invited_1",
        "t_1",
        adminRole.id,
      );
      expect(preferred.slug).toBe("admin");

      const fallback = await service.assignDefaultTenantMemberRole(
        "u_invited_2",
        "t_1",
        "deleted_role_id",
      );
      expect(fallback.slug).toBe("member");
    });
    // @strip:tenant:end

    it("hasPool and closePool safely handle uninitialized pools", async () => {
      await closePool();
      expect(hasPool()).toBe(false);
    });
  });
});
