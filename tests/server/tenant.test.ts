import { Hono } from "hono";
import { hc } from "hono/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { app, type AppType } from "@/server/app";
import { handleAppError } from "@/server/errors";
import {
  ACTIVE_TENANT_COOKIE,
  requireTenant,
  requireTenantRole,
  type TenantMembershipLookupResult,
} from "@/server/middleware/tenant.middleware";
import { createAuthRoutes } from "@/server/modules/auth/auth.routes";
// @strip:rbac:start
import type {
  RbacRepository,
  RoleWithPermissions,
} from "@/server/modules/rbac/rbac.repository";
import { createRbacRoutes } from "@/server/modules/rbac/rbac.routes";
import { createRbacService } from "@/server/modules/rbac/rbac.service";
// @strip:rbac:end
import type {
  CreateInvitationRepoInput,
  CreateTenantWithOwnerInput,
  TenantInvitationDetail,
  TenantInvitationRecord,
  TenantInvitationWithTenant,
  TenantMemberDetail,
  TenantMembershipRecord,
  TenantRecord,
  TenantRepository,
  UserTenantWithMembership,
} from "@/server/modules/tenant/tenant.repository";
import { createTenantRoutes } from "@/server/modules/tenant/tenant.routes";
import {
  createTenantService,
  type OnInvitationCreatedHook,
} from "@/server/modules/tenant/tenant.service";
import type { AppEnv } from "@/server/types";
import type { AuthSession, AuthUser } from "@/shared/types/auth";

interface InMemoryUser {
  id: string;
  name: string;
  email: string;
  image: string | null;
}

interface InMemoryTenantStore {
  users: InMemoryUser[];
  tenants: TenantRecord[];
  memberships: TenantMembershipRecord[];
  invitations: TenantInvitationRecord[];
  // @strip:rbac:start
  roles: RoleWithPermissions[];
  userRoles: Array<{ userId: string; roleId: string; tenantId: string }>;
  // @strip:rbac:end
}

function createInMemoryTenantRepository(
  seed: Partial<InMemoryTenantStore> = {},
): TenantRepository & { store: InMemoryTenantStore } {
  let seq = 1;
  const store: InMemoryTenantStore = {
    users: [...(seed.users ?? [])],
    tenants: [...(seed.tenants ?? [])],
    memberships: [...(seed.memberships ?? [])],
    invitations: [...(seed.invitations ?? [])],
    // @strip:rbac:start
    roles: [...(seed.roles ?? [])],
    userRoles: [...(seed.userRoles ?? [])],
    // @strip:rbac:end
  };

  const repo: TenantRepository & { store: InMemoryTenantStore } = {
    store,

    async findTenantById(tenantId) {
      return store.tenants.find((t) => t.id === tenantId) ?? null;
    },

    async findTenantBySlug(slug) {
      return store.tenants.find((t) => t.slug === slug) ?? null;
    },

    async findMembership(userId, tenantId) {
      return (
        store.memberships.find(
          (m) => m.userId === userId && m.tenantId === tenantId,
        ) ?? null
      );
    },

    async findTenantAndMembership(
      userId,
      tenantId,
    ): Promise<TenantMembershipLookupResult | null> {
      const membership = store.memberships.find(
        (m) => m.userId === userId && m.tenantId === tenantId,
      );
      if (!membership) {
        return null;
      }
      const tenant = store.tenants.find((t) => t.id === tenantId);
      if (!tenant) {
        return null;
      }
      return {
        tenant: {
          id: tenant.id,
          name: tenant.name,
          slug: tenant.slug,
          createdByUserId: tenant.createdByUserId,
        },
        membership: {
          id: membership.id,
          tenantId: membership.tenantId,
          userId: membership.userId,
          role: membership.role,
        },
      };
    },

    async listUserTenants(userId): Promise<UserTenantWithMembership[]> {
      return store.memberships
        .filter((m) => m.userId === userId)
        .map((membership) => {
          const tenant = store.tenants.find(
            (t) => t.id === membership.tenantId,
          );
          if (!tenant) {
            return null;
          }
          return { tenant, membership };
        })
        .filter((item): item is UserTenantWithMembership => item !== null);
    },

    async createTenantWithOwner(input: CreateTenantWithOwnerInput) {
      if (store.tenants.some((t) => t.slug === input.slug)) {
        const pgError = new Error(
          "duplicate key value violates unique constraint",
        ) as Error & {
          code: string;
        };
        pgError.code = "23505";
        throw pgError;
      }
      const now = new Date();
      const tenant: TenantRecord = {
        id: `tenant_${seq++}`,
        name: input.name,
        slug: input.slug,
        createdByUserId: input.createdByUserId,
        createdAt: now,
        updatedAt: now,
      };
      const membership: TenantMembershipRecord = {
        id: `member_${seq++}`,
        tenantId: tenant.id,
        userId: input.createdByUserId,
        role: "owner",
        createdAt: now,
      };
      store.tenants.push(tenant);
      store.memberships.push(membership);
      return { tenant, membership };
    },

    async updateTenant(tenantId, input) {
      const target = store.tenants.find((t) => t.id === tenantId);
      if (!target) {
        return null;
      }
      target.name = input.name;
      target.updatedAt = new Date();
      return target;
    },

    async deleteTenant(tenantId) {
      const idx = store.tenants.findIndex((t) => t.id === tenantId);
      if (idx === -1) {
        return false;
      }
      store.tenants.splice(idx, 1);
      store.memberships = store.memberships.filter(
        (m) => m.tenantId !== tenantId,
      );
      store.invitations = store.invitations.filter(
        (i) => i.tenantId !== tenantId,
      );
      // @strip:rbac:start
      store.roles = store.roles.filter((r) => r.tenantId !== tenantId);
      store.userRoles = store.userRoles.filter(
        (ur) => ur.tenantId !== tenantId,
      );
      // @strip:rbac:end
      return true;
    },

    async listMembers(tenantId): Promise<TenantMemberDetail[]> {
      return store.memberships
        .filter((m) => m.tenantId === tenantId)
        .map((m) => {
          const user = store.users.find((u) => u.id === m.userId) ?? {
            id: m.userId,
            name: "Unknown",
            email: `${m.userId}@example.com`,
            image: null,
          };
          return {
            ...m,
            user,
          };
        });
    },

    async isMemberByEmail(tenantId, email) {
      const normalized = email.trim().toLowerCase();
      return store.memberships.some((m) => {
        if (m.tenantId !== tenantId) {
          return false;
        }
        const user = store.users.find((u) => u.id === m.userId);
        return user?.email.trim().toLowerCase() === normalized;
      });
    },

    async removeMember(tenantId, userId) {
      const idx = store.memberships.findIndex(
        (m) => m.tenantId === tenantId && m.userId === userId,
      );
      if (idx === -1) {
        return false;
      }
      store.memberships.splice(idx, 1);
      // @strip:rbac:start
      store.userRoles = store.userRoles.filter(
        (ur) => !(ur.tenantId === tenantId && ur.userId === userId),
      );
      // @strip:rbac:end
      return true;
    },

    // @strip:rbac:start
    // @strip:rbac:fallback
    // async updateMemberRole(tenantId, userId, role) {
    //   const target = store.memberships.find(
    //     (m) => m.tenantId === tenantId && m.userId === userId,
    //   );
    //   if (!target) {
    //     return null;
    //   }
    //   target.role = role;
    //   const user = store.users.find((u) => u.id === userId) ?? {
    //     id: userId,
    //     name: "Unknown",
    //     email: `${userId}@example.com`,
    //     image: null,
    //   };
    //   return { ...target, user };
    // },
    // @strip:rbac:end

    async listInvitations(tenantId): Promise<TenantInvitationDetail[]> {
      return store.invitations
        .filter((inv) => inv.tenantId === tenantId && inv.acceptedAt === null)
        .map((inv) => {
          // @strip:rbac:start
          const role = inv.rbacRoleId
            ? (store.roles.find((r) => r.id === inv.rbacRoleId) ?? null)
            : null;
          return {
            ...inv,
            rbacRole: role
              ? { id: role.id, name: role.name, slug: role.slug }
              : null,
          };
          // @strip:rbac:fallback
          // return { ...inv };
          // @strip:rbac:end
        });
    },

    async createInvitation(
      input: CreateInvitationRepoInput,
    ): Promise<TenantInvitationDetail> {
      const created: TenantInvitationRecord = {
        id: `inv_${seq++}`,
        tenantId: input.tenantId,
        email: input.email,
        token: input.token,
        invitedByUserId: input.invitedByUserId,
        // @strip:rbac:start
        rbacRoleId: input.rbacRoleId ?? null,
        // @strip:rbac:fallback
        // memberRole: input.memberRole ?? "member",
        // @strip:rbac:end
        expiresAt: input.expiresAt,
        acceptedAt: null,
        createdAt: new Date(),
      };
      store.invitations.push(created);
      // @strip:rbac:start
      const role = created.rbacRoleId
        ? (store.roles.find((r) => r.id === created.rbacRoleId) ?? null)
        : null;
      return {
        ...created,
        rbacRole: role
          ? { id: role.id, name: role.name, slug: role.slug }
          : null,
      };
      // @strip:rbac:fallback
      // return { ...created };
      // @strip:rbac:end
    },

    async findInvitationById(invitationId, tenantId) {
      return (
        store.invitations.find(
          (i) => i.id === invitationId && i.tenantId === tenantId,
        ) ?? null
      );
    },

    async deleteInvitation(invitationId, tenantId) {
      const idx = store.invitations.findIndex(
        (i) => i.id === invitationId && i.tenantId === tenantId,
      );
      if (idx === -1) {
        return false;
      }
      store.invitations.splice(idx, 1);
      return true;
    },

    async findInvitationByToken(
      token,
    ): Promise<TenantInvitationWithTenant | null> {
      const invitation = store.invitations.find((i) => i.token === token);
      if (!invitation) {
        return null;
      }
      const tenant = store.tenants.find((t) => t.id === invitation.tenantId);
      if (!tenant) {
        return null;
      }
      return { invitation, tenant };
    },

    async acceptInvitation(input) {
      const invitation = store.invitations.find(
        (i) => i.id === input.invitationId && i.acceptedAt === null,
      );
      if (!invitation) {
        return { accepted: false, membership: null, insertedNewMember: false };
      }

      invitation.acceptedAt = input.acceptedAt;
      const existing = store.memberships.find(
        (m) => m.tenantId === input.tenantId && m.userId === input.userId,
      );
      if (existing) {
        return {
          accepted: true,
          membership: existing,
          insertedNewMember: false,
        };
      }

      const membership: TenantMembershipRecord = {
        id: `member_${seq++}`,
        tenantId: input.tenantId,
        userId: input.userId,
        role: input.role,
        createdAt: new Date(),
      };
      store.memberships.push(membership);
      return {
        accepted: true,
        membership,
        insertedNewMember: true,
      };
    },
  };

  return repo;
}

// @strip:rbac:start
function createInMemoryRbacHooks(store: InMemoryTenantStore) {
  let roleSeq = 1;
  const rbacRepo: Pick<
    RbacRepository,
    | "getUserPermissions"
    | "getUserRoles"
    | "listUserMemberships"
    | "findRoleById"
    | "findRoleBySlug"
    | "ensureSystemRole"
    | "assignUserRole"
    | "createRole"
  > = {
    async getUserPermissions(userId, tenantId) {
      const assignedIds = new Set(
        store.userRoles
          .filter((ur) => ur.userId === userId && ur.tenantId === tenantId)
          .map((ur) => ur.roleId),
      );
      const perms = new Set<RoleWithPermissions["permissions"][number]>();
      for (const role of store.roles) {
        if (role.tenantId === tenantId && assignedIds.has(role.id)) {
          for (const p of role.permissions) perms.add(p);
        }
      }
      return Array.from(perms);
    },
    async getUserRoles(userId, tenantId) {
      const assignedIds = new Set(
        store.userRoles
          .filter((ur) => ur.userId === userId && ur.tenantId === tenantId)
          .map((ur) => ur.roleId),
      );
      return store.roles
        .filter((r) => r.tenantId === tenantId && assignedIds.has(r.id))
        .map((r) => ({
          id: r.id,
          name: r.name,
          slug: r.slug,
          isSystem: r.isSystem,
        }));
    },
    async listUserMemberships(userId) {
      return store.memberships
        .filter((m) => m.userId === userId)
        .map((m) => ({
          id: m.id,
          tenantId: m.tenantId,
          userId: m.userId,
          role: m.role,
        }));
    },
    async findRoleById(roleId, tenantId) {
      return (
        store.roles.find((r) => r.id === roleId && r.tenantId === tenantId) ??
        null
      );
    },
    async findRoleBySlug(slug, tenantId) {
      return (
        store.roles.find((r) => r.slug === slug && r.tenantId === tenantId) ??
        null
      );
    },
    async createRole(input) {
      const now = new Date();
      const role: RoleWithPermissions = {
        id: `role_${roleSeq++}`,
        tenantId: input.tenantId ?? "global",
        name: input.name,
        slug: input.slug,
        description: input.description,
        isSystem: input.isSystem ?? false,
        permissions: [...input.permissions],
        createdAt: now,
        updatedAt: now,
      };
      store.roles.push(role);
      return role;
    },
    async ensureSystemRole(input) {
      const existing = await rbacRepo.findRoleBySlug(
        input.slug,
        input.tenantId,
      );
      if (existing) {
        return existing;
      }
      return rbacRepo.createRole(input);
    },
    async assignUserRole(userId, roleId, tenantId) {
      const exists = store.userRoles.some(
        (ur) =>
          ur.userId === userId &&
          ur.roleId === roleId &&
          ur.tenantId === tenantId,
      );
      if (!exists) {
        store.userRoles.push({
          userId,
          roleId,
          tenantId: tenantId ?? "global",
        });
      }
    },
  };

  const rbacService = createRbacService(rbacRepo as unknown as RbacRepository);
  return {
    rbacService,
    hooks: {
      seedDefaultTenantRoles: rbacService.seedDefaultTenantRoles,
      assignDefaultTenantMemberRole: rbacService.assignDefaultTenantMemberRole,
      findRoleById: rbacRepo.findRoleById,
      getUserPermissions: rbacService.getUserPermissions,
    },
  };
}
// @strip:rbac:end

function makeUser(id: string, email: string, name = "Test User"): AuthUser {
  return { id, email, name, image: null };
}

function makeSession(userId: string): AuthSession {
  return {
    id: `sess_${userId}`,
    userId,
    expiresAt: new Date("2030-01-01T00:00:00.000Z"),
  };
}

describe("Task 6: Multi-Tenant backend module, middleware & invitations", () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  describe("requireTenant() & requireTenantRole() middleware", () => {
    it("prefers X-Tenant-Id over active_tenant_id cookie, falls back to cookie, and rejects missing (400) or non-member (403)", async () => {
      const repo = createInMemoryTenantRepository({
        tenants: [
          {
            id: "t_1",
            name: "Alpha",
            slug: "alpha",
            createdByUserId: "u_1",
            createdAt: new Date(),
            updatedAt: new Date(),
          },
          {
            id: "t_2",
            name: "Beta",
            slug: "beta",
            createdByUserId: "u_1",
            createdAt: new Date(),
            updatedAt: new Date(),
          },
          {
            id: "t_other",
            name: "Other",
            slug: "other",
            createdByUserId: "u_other",
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        ],
        memberships: [
          {
            id: "m_1",
            tenantId: "t_1",
            userId: "u_1",
            role: "owner",
            createdAt: new Date(),
          },
          {
            id: "m_2",
            tenantId: "t_2",
            userId: "u_1",
            role: "member",
            createdAt: new Date(),
          },
        ],
      });

      const testApp = new Hono<AppEnv>()
        .onError(handleAppError)
        .use("*", async (c, next) => {
          if (c.req.header("x-unauth") !== "1") {
            c.set("user", makeUser("u_1", "u1@example.com"));
            c.set("session", makeSession("u_1"));
          } else {
            c.set("user", null);
            c.set("session", null);
          }
          await next();
        })
        .get(
          "/scoped",
          requireTenant({ findMembership: repo.findTenantAndMembership }),
          (c) =>
            c.json({
              tenant: c.get("tenant"),
              membership: c.get("membership"),
            }),
        )
        .delete(
          "/owner-only",
          requireTenant({ findMembership: repo.findTenantAndMembership }),
          requireTenantRole("owner"),
          (c) => c.json({ ok: true }),
        );

      expect(ACTIVE_TENANT_COOKIE).toBe("active_tenant_id");

      // Unauthenticated -> 401
      const unauthRes = await testApp.request("/scoped", {
        headers: { "x-unauth": "1", "X-Tenant-Id": "t_1" },
      });
      expect(unauthRes.status).toBe(401);

      // Missing header and cookie -> 400 TENANT_REQUIRED
      const missingRes = await testApp.request("/scoped");
      expect(missingRes.status).toBe(400);
      expect(await missingRes.json()).toEqual({
        error: {
          code: "TENANT_REQUIRED",
          message: expect.any(String),
        },
      });

      // Cookie resolves tenant when header absent
      const cookieRes = await testApp.request("/scoped", {
        headers: { cookie: `${ACTIVE_TENANT_COOKIE}=t_1` },
      });
      expect(cookieRes.status).toBe(200);
      expect(
        (await cookieRes.json()) as { tenant: { id: string } },
      ).toMatchObject({
        tenant: { id: "t_1" },
        membership: { role: "owner" },
      });

      // X-Tenant-Id overrides cookie
      const headerOverrideRes = await testApp.request("/scoped", {
        headers: {
          "X-Tenant-Id": "t_2",
          cookie: `${ACTIVE_TENANT_COOKIE}=t_1`,
        },
      });
      expect(headerOverrideRes.status).toBe(200);
      expect(await headerOverrideRes.json()).toMatchObject({
        tenant: { id: "t_2" },
        membership: { role: "member" },
      });

      // X-Tenant-Id for non-member rejects with 403 NOT_TENANT_MEMBER even when cookie is valid
      const nonMemberRes = await testApp.request("/scoped", {
        headers: {
          "X-Tenant-Id": "t_other",
          cookie: `${ACTIVE_TENANT_COOKIE}=t_1`,
        },
      });
      expect(nonMemberRes.status).toBe(403);
      expect(await nonMemberRes.json()).toEqual({
        error: {
          code: "NOT_TENANT_MEMBER",
          message: expect.any(String),
        },
      });

      // requireTenantRole("owner") rejects non-owner with 403
      const memberOwnerRouteRes = await testApp.request("/owner-only", {
        method: "DELETE",
        headers: { "X-Tenant-Id": "t_2" },
      });
      expect(memberOwnerRouteRes.status).toBe(403);

      const ownerRouteRes = await testApp.request("/owner-only", {
        method: "DELETE",
        headers: { "X-Tenant-Id": "t_1" },
      });
      expect(ownerRouteRes.status).toBe(200);
    });
  });

  describe("createTenant, active workspace switching, GET /api/me & member removal", () => {
    it("createTenant adds creator as owner, seeds default roles (Mode 1), handles slug 23505 collisions, and sets httpOnly cookie", async () => {
      const repo = createInMemoryTenantRepository({
        users: [
          {
            id: "u_owner",
            name: "Owner",
            email: "owner@example.com",
            image: null,
          },
          {
            id: "u_member",
            name: "Member",
            email: "member@example.com",
            image: null,
          },
        ],
      });

      // @strip:rbac:start
      const { hooks, rbacService } = createInMemoryRbacHooks(repo.store);
      const seedSpy = vi.spyOn(hooks, "seedDefaultTenantRoles");
      const service = createTenantService(repo, { rbacHooks: hooks });
      // @strip:rbac:fallback
      // const service = createTenantService(repo);
      // @strip:rbac:end

      const testApp = new Hono<AppEnv>()
        .basePath("/api")
        .onError(handleAppError)
        .use("*", async (c, next) => {
          const actorId = c.req.header("x-actor-id") ?? "u_owner";
          const actorEmail =
            actorId === "u_owner" ? "owner@example.com" : "member@example.com";
          c.set("user", makeUser(actorId, actorEmail));
          c.set("session", makeSession(actorId));
          await next();
        })
        .route(
          "/",
          createAuthRoutes({
            getMeTenantState: service.getMeTenantState,
            // @strip:rbac:start
            getMeRbacState: rbacService.getMeRbacState,
            // @strip:rbac:end
          }),
        )
        .route(
          "/tenants",
          createTenantRoutes({
            service,
            // @strip:rbac:start
            getUserPermissions: hooks.getUserPermissions,
            // @strip:rbac:end
          }),
        );

      // 0 tenants -> GET /api/me returns null activeTenant and membership
      const emptyMeRes = await testApp.request("/api/me");
      expect(emptyMeRes.status).toBe(200);
      expect(await emptyMeRes.json()).toMatchObject({
        tenants: [],
        activeTenant: null,
        membership: null,
      });

      // Create first workspace
      const createRes = await testApp.request("/api/tenants", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Acme Corp" }),
      });
      expect(createRes.status).toBe(201);
      const setCookieHeader = createRes.headers.get("set-cookie") ?? "";
      expect(setCookieHeader).toContain(`${ACTIVE_TENANT_COOKIE}=`);
      expect(setCookieHeader.toLowerCase()).toContain("httponly");
      expect(setCookieHeader.toLowerCase()).toContain("samesite=lax");

      const created = (await createRes.json()) as {
        tenant: TenantRecord;
        membership: TenantMembershipRecord;
      };
      expect(created.tenant.slug).toBe("acme-corp");
      expect(created.membership.role).toBe("owner");
      expect(created.membership.userId).toBe("u_owner");

      // @strip:rbac:start
      expect(seedSpy).toHaveBeenCalledWith(created.tenant.id);
      const seededRoles = repo.store.roles.filter(
        (r) => r.tenantId === created.tenant.id,
      );
      expect(seededRoles.map((r) => r.slug).sort()).toEqual([
        "admin",
        "member",
      ]);
      // @strip:rbac:end

      // Creating another workspace with same name (auto-slug) retries with suffix cleanly even on 23505 collision
      const origCreateWithOwner = repo.createTenantWithOwner.bind(repo);
      let firstAttempt = true;
      vi.spyOn(repo, "createTenantWithOwner").mockImplementation(
        async (input) => {
          if (firstAttempt) {
            firstAttempt = false;
            const err = new Error("unique violation") as Error & {
              code: string;
            };
            err.code = "23505";
            throw err;
          }
          return origCreateWithOwner(input);
        },
      );
      const secondCreateRes = await testApp.request("/api/tenants", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Acme Corp" }),
      });
      expect(secondCreateRes.status).toBe(201);
      const secondCreated = (await secondCreateRes.json()) as {
        tenant: TenantRecord;
      };
      expect(secondCreated.tenant.slug).toMatch(/^acme-corp-[a-f0-9]+$/);

      // Explicit duplicate slug returns 409 TENANT_SLUG_TAKEN
      const dupSlugRes = await testApp.request("/api/tenants", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Another Acme", slug: "acme-corp" }),
      });
      expect(dupSlugRes.status).toBe(409);
      expect(await dupSlugRes.json()).toMatchObject({
        error: { code: "TENANT_SLUG_TAKEN" },
      });

      // GET /api/me auto-falls back to first tenant when cookie is invalid
      const fallbackMeRes = await testApp.request("/api/me", {
        headers: { cookie: `${ACTIVE_TENANT_COOKIE}=nonexistent_tenant` },
      });
      expect(fallbackMeRes.status).toBe(200);
      expect(await fallbackMeRes.json()).toMatchObject({
        activeTenant: { id: created.tenant.id },
        membership: { tenantId: created.tenant.id, role: "owner" },
      });

      // POST /api/tenants/active switches workspace & rejects non-member
      const switchRes = await testApp.request("/api/tenants/active", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tenantId: secondCreated.tenant.id }),
      });
      expect(switchRes.status).toBe(200);
      expect(switchRes.headers.get("set-cookie")).toContain(
        `${ACTIVE_TENANT_COOKIE}=${secondCreated.tenant.id}`,
      );

      const badSwitchRes = await testApp.request("/api/tenants/active", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-actor-id": "u_member",
        },
        body: JSON.stringify({ tenantId: created.tenant.id }),
      });
      expect(badSwitchRes.status).toBe(403);

      // Update workspace name
      const patchRes = await testApp.request("/api/tenants/current", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-Tenant-Id": created.tenant.id,
        },
        body: JSON.stringify({ name: "Acme Updated" }),
      });
      expect(patchRes.status).toBe(200);
      expect(await patchRes.json()).toMatchObject({
        tenant: { id: created.tenant.id, name: "Acme Updated" },
      });

      // Add a regular member and verify removeMember owner protection
      repo.store.memberships.push({
        id: "m_extra",
        tenantId: created.tenant.id,
        userId: "u_member",
        role: "member",
        createdAt: new Date(),
      });

      // Refuses removing owner -> 403 CANNOT_REMOVE_OWNER
      const removeOwnerRes = await testApp.request(
        "/api/tenants/current/members/u_owner",
        {
          method: "DELETE",
          headers: { "X-Tenant-Id": created.tenant.id },
        },
      );
      expect(removeOwnerRes.status).toBe(403);
      expect(await removeOwnerRes.json()).toEqual({
        error: {
          code: "CANNOT_REMOVE_OWNER",
          message: expect.any(String),
        },
      });

      // Member cannot delete workspace -> 403
      const memberDeleteRes = await testApp.request("/api/tenants/current", {
        method: "DELETE",
        headers: {
          "X-Tenant-Id": created.tenant.id,
          "x-actor-id": "u_member",
        },
      });
      expect(memberDeleteRes.status).toBe(403);

      // Owner can remove member
      const removeMemberRes = await testApp.request(
        "/api/tenants/current/members/u_member",
        {
          method: "DELETE",
          headers: { "X-Tenant-Id": created.tenant.id },
        },
      );
      expect(removeMemberRes.status).toBe(200);
      expect(
        repo.store.memberships.some(
          (m) => m.tenantId === created.tenant.id && m.userId === "u_member",
        ),
      ).toBe(false);

      // Owner can delete workspace
      const deleteTenantRes = await testApp.request("/api/tenants/current", {
        method: "DELETE",
        headers: {
          "X-Tenant-Id": created.tenant.id,
          cookie: `${ACTIVE_TENANT_COOKIE}=${created.tenant.id}`,
        },
      });
      expect(deleteTenantRes.status).toBe(200);
      expect(repo.store.tenants.some((t) => t.id === created.tenant.id)).toBe(
        false,
      );
    });

    // @strip:rbac:start
    // @strip:rbac:fallback
    // it("supports Mode 2 PATCH /current/members/:userId/role for owner and rejects non-owner or modifying owner", async () => {
    //   const repo = createInMemoryTenantRepository({
    //     users: [
    //       {
    //         id: "u_owner",
    //         name: "Owner",
    //         email: "owner@example.com",
    //         image: null,
    //       },
    //       {
    //         id: "u_member",
    //         name: "Member",
    //         email: "member@example.com",
    //         image: null,
    //       },
    //     ],
    //     tenants: [
    //       {
    //         id: "t_1",
    //         name: "Mode2 Org",
    //         slug: "mode2-org",
    //         createdByUserId: "u_owner",
    //         createdAt: new Date(),
    //         updatedAt: new Date(),
    //       },
    //     ],
    //     memberships: [
    //       {
    //         id: "m_1",
    //         tenantId: "t_1",
    //         userId: "u_owner",
    //         role: "owner",
    //         createdAt: new Date(),
    //       },
    //       {
    //         id: "m_2",
    //         tenantId: "t_1",
    //         userId: "u_member",
    //         role: "member",
    //         createdAt: new Date(),
    //       },
    //     ],
    //   });
    //   const service = createTenantService(repo);
    //   const testApp = new Hono<AppEnv>()
    //     .basePath("/api")
    //     .onError(handleAppError)
    //     .use("*", async (c, next) => {
    //       const actorId = c.req.header("x-actor-id") ?? "u_owner";
    //       c.set("user", makeUser(actorId, `${actorId}@example.com`));
    //       c.set("session", makeSession(actorId));
    //       await next();
    //     })
    //     .route("/tenants", createTenantRoutes({ service }));
    //
    //   // Promote member to admin
    //   const promoteRes = await testApp.request(
    //     "/api/tenants/current/members/u_member/role",
    //     {
    //       method: "PATCH",
    //       headers: {
    //         "Content-Type": "application/json",
    //         "X-Tenant-Id": "t_1",
    //       },
    //       body: JSON.stringify({ role: "admin" }),
    //     },
    //   );
    //   expect(promoteRes.status).toBe(200);
    //   expect(await promoteRes.json()).toMatchObject({
    //     member: { userId: "u_member", role: "admin" },
    //   });
    //
    //   // Admin cannot change roles -> 403
    //   const adminRes = await testApp.request(
    //     "/api/tenants/current/members/u_member/role",
    //     {
    //       method: "PATCH",
    //       headers: {
    //         "Content-Type": "application/json",
    //         "X-Tenant-Id": "t_1",
    //         "x-actor-id": "u_member",
    //       },
    //       body: JSON.stringify({ role: "member" }),
    //     },
    //   );
    //   expect(adminRes.status).toBe(403);
    //
    //   // Owner cannot change owner role -> 403
    //   const ownerSelfRes = await testApp.request(
    //     "/api/tenants/current/members/u_owner/role",
    //     {
    //       method: "PATCH",
    //       headers: {
    //         "Content-Type": "application/json",
    //         "X-Tenant-Id": "t_1",
    //       },
    //       body: JSON.stringify({ role: "admin" }),
    //     },
    //   );
    //   expect(ownerSelfRes.status).toBe(403);
    // });
    // @strip:rbac:end
  });

  describe("Invitations & Review Focus #5 (expiry, reuse, email mismatch, case-insensitive match)", () => {
    it("creates 32-byte hex invitations with 7-day expiry, calls hook, rejects expired/accepted/mismatched tokens, and accepts case-insensitive match", async () => {
      const repo = createInMemoryTenantRepository({
        users: [
          {
            id: "u_owner",
            name: "Owner",
            email: "owner@example.com",
            image: null,
          },
          {
            id: "u_alice",
            name: "Alice",
            email: "Alice.Smith@Example.COM",
            image: null,
          },
          {
            id: "u_mallory",
            name: "Mallory",
            email: "mallory@example.com",
            image: null,
          },
        ],
        tenants: [
          {
            id: "t_1",
            name: "Acme",
            slug: "acme",
            createdByUserId: "u_owner",
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        ],
        memberships: [
          {
            id: "m_owner",
            tenantId: "t_1",
            userId: "u_owner",
            role: "owner",
            createdAt: new Date(),
          },
        ],
      });

      const onInvitationCreated = vi.fn<OnInvitationCreatedHook>();
      const fixedNow = new Date("2026-06-01T12:00:00.000Z");

      // @strip:rbac:start
      const { hooks } = createInMemoryRbacHooks(repo.store);
      const { adminRole } = await hooks.seedDefaultTenantRoles("t_1");
      const service = createTenantService(repo, {
        rbacHooks: hooks,
        onInvitationCreated,
        now: () => fixedNow,
      });
      // @strip:rbac:fallback
      // const service = createTenantService(repo, {
      //   onInvitationCreated,
      //   now: () => fixedNow,
      // });
      // @strip:rbac:end

      const testApp = new Hono<AppEnv>()
        .basePath("/api")
        .onError(handleAppError)
        .use("*", async (c, next) => {
          const actorId = c.req.header("x-actor-id");
          if (actorId === "u_owner") {
            c.set("user", makeUser("u_owner", "owner@example.com", "Owner"));
            c.set("session", makeSession("u_owner"));
          } else if (actorId === "u_alice") {
            c.set(
              "user",
              makeUser("u_alice", "Alice.Smith@Example.COM", "Alice"),
            );
            c.set("session", makeSession("u_alice"));
          } else if (actorId === "u_mallory") {
            c.set(
              "user",
              makeUser("u_mallory", "mallory@example.com", "Mallory"),
            );
            c.set("session", makeSession("u_mallory"));
          } else {
            c.set("user", null);
            c.set("session", null);
          }
          await next();
        })
        .route(
          "/tenants",
          createTenantRoutes({
            service,
            // @strip:rbac:start
            getUserPermissions: hooks.getUserPermissions,
            // @strip:rbac:end
          }),
        );

      // Create invitation with mixed-case email -> normalized lowercase, 32-byte hex token, 7d expiry
      const createInvRes = await testApp.request(
        "/api/tenants/current/invitations",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-actor-id": "u_owner",
            "X-Tenant-Id": "t_1",
          },
          body: JSON.stringify({
            email: "alice.smith@example.com",
            // @strip:rbac:start
            rbacRoleId: adminRole.id,
            // @strip:rbac:fallback
            // memberRole: "admin",
            // @strip:rbac:end
          }),
        },
      );
      expect(createInvRes.status).toBe(201);
      const { invitation } = (await createInvRes.json()) as {
        invitation: TenantInvitationDetail;
      };
      expect(invitation.email).toBe("alice.smith@example.com");
      expect(invitation.token).toMatch(/^[a-f0-9]{64}$/);
      expect(new Date(invitation.expiresAt).getTime()).toBe(
        fixedNow.getTime() + 7 * 24 * 60 * 60 * 1000,
      );
      expect(onInvitationCreated).toHaveBeenCalledTimes(1);

      // Public preview works unauthenticated without leaking token or internal IDs
      const previewRes = await testApp.request(
        `/api/tenants/invitations/${invitation.token}`,
      );
      expect(previewRes.status).toBe(200);
      const previewText = await previewRes.text();
      expect(previewText).not.toContain(invitation.token);
      expect(JSON.parse(previewText)).toMatchObject({
        invitation: {
          tenant: { name: "Acme", slug: "acme" },
          email: "alice.smith@example.com",
          status: "pending",
        },
      });

      // Unauthenticated accept -> 401
      const unauthAcceptRes = await testApp.request(
        `/api/tenants/invitations/${invitation.token}/accept`,
        { method: "POST" },
      );
      expect(unauthAcceptRes.status).toBe(401);

      // Missing token accept -> 404 INVITATION_NOT_FOUND
      const missingAcceptRes = await testApp.request(
        "/api/tenants/invitations/missing_token_value/accept",
        {
          method: "POST",
          headers: { "x-actor-id": "u_alice" },
        },
      );
      expect(missingAcceptRes.status).toBe(404);

      // Email mismatch -> 403 INVITATION_EMAIL_MISMATCH
      const mismatchRes = await testApp.request(
        `/api/tenants/invitations/${invitation.token}/accept`,
        {
          method: "POST",
          headers: { "x-actor-id": "u_mallory" },
        },
      );
      expect(mismatchRes.status).toBe(403);
      expect(await mismatchRes.json()).toEqual({
        error: {
          code: "INVITATION_EMAIL_MISMATCH",
          message: expect.any(String),
        },
      });

      // Case-insensitive email match -> 200 & sets active_tenant_id cookie & assigns role
      const acceptRes = await testApp.request(
        `/api/tenants/invitations/${invitation.token}/accept`,
        {
          method: "POST",
          headers: { "x-actor-id": "u_alice" },
        },
      );
      expect(acceptRes.status).toBe(200);
      expect(acceptRes.headers.get("set-cookie")).toContain(
        `${ACTIVE_TENANT_COOKIE}=t_1`,
      );
      const acceptedBody = (await acceptRes.json()) as {
        tenant: { id: string };
        membership: TenantMembershipRecord;
      };
      expect(acceptedBody.tenant.id).toBe("t_1");
      // @strip:rbac:start
      expect(acceptedBody.membership.role).toBe("member");
      expect(await hooks.getUserPermissions("u_alice", "t_1")).toContain(
        "member:invite",
      );
      // @strip:rbac:fallback
      // expect(acceptedBody.membership.role).toBe("admin");
      // @strip:rbac:end

      // Re-using already accepted token -> 409 INVITATION_ALREADY_ACCEPTED
      const reuseRes = await testApp.request(
        `/api/tenants/invitations/${invitation.token}/accept`,
        {
          method: "POST",
          headers: { "x-actor-id": "u_alice" },
        },
      );
      expect(reuseRes.status).toBe(409);
      expect(await reuseRes.json()).toEqual({
        error: {
          code: "INVITATION_ALREADY_ACCEPTED",
          message: expect.any(String),
        },
      });

      // Expired invitation -> 410 INVITATION_EXPIRED
      repo.store.invitations.push({
        id: "inv_expired",
        tenantId: "t_1",
        email: "alice.smith@example.com",
        token: "a".repeat(64),
        invitedByUserId: "u_owner",
        // @strip:rbac:start
        rbacRoleId: null,
        // @strip:rbac:fallback
        // memberRole: "member",
        // @strip:rbac:end
        expiresAt: new Date(fixedNow.getTime() - 1000),
        acceptedAt: null,
        createdAt: new Date(fixedNow.getTime() - 10000),
      });

      const expiredRes = await testApp.request(
        `/api/tenants/invitations/${"a".repeat(64)}/accept`,
        {
          method: "POST",
          headers: { "x-actor-id": "u_alice" },
        },
      );
      expect(expiredRes.status).toBe(410);
      expect(await expiredRes.json()).toEqual({
        error: {
          code: "INVITATION_EXPIRED",
          message: expect.any(String),
        },
      });

      // Revoking pending invitation removes it
      const secondInviteRes = await testApp.request(
        "/api/tenants/current/invitations",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-actor-id": "u_owner",
            "X-Tenant-Id": "t_1",
          },
          body: JSON.stringify({
            email: "pending@example.com",
          }),
        },
      );
      expect(secondInviteRes.status).toBe(201);
      const { invitation: pendingInv } = (await secondInviteRes.json()) as {
        invitation: TenantInvitationDetail;
      };

      // Inviting an already-active member -> 409 ALREADY_TENANT_MEMBER
      const dupMemberInviteRes = await testApp.request(
        "/api/tenants/current/invitations",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-actor-id": "u_owner",
            "X-Tenant-Id": "t_1",
          },
          body: JSON.stringify({
            email: "alice.smith@example.com",
          }),
        },
      );
      expect(dupMemberInviteRes.status).toBe(409);
      expect(await dupMemberInviteRes.json()).toMatchObject({
        error: { code: "ALREADY_TENANT_MEMBER" },
      });

      // @strip:rbac:start
      // Inviting with invalid/cross-tenant rbacRoleId -> 400 INVALID_ROLE_ID
      const invalidRoleInviteRes = await testApp.request(
        "/api/tenants/current/invitations",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-actor-id": "u_owner",
            "X-Tenant-Id": "t_1",
          },
          body: JSON.stringify({
            email: "someone@example.com",
            rbacRoleId: "foreign_role_id",
          }),
        },
      );
      expect(invalidRoleInviteRes.status).toBe(400);
      expect(await invalidRoleInviteRes.json()).toMatchObject({
        error: { code: "INVALID_ROLE_ID" },
      });

      // Non-owner with member:invite lacking tenant:delete cannot invite with a role granting tenant:delete
      const deleterRole: RoleWithPermissions = {
        id: "role_deleter",
        tenantId: "t_1",
        name: "Deleter",
        slug: "deleter",
        description: null,
        isSystem: false,
        permissions: ["tenant:delete"],
        createdAt: fixedNow,
        updatedAt: fixedNow,
      };
      repo.store.roles.push(deleterRole);
      const escInviteRes = await testApp.request(
        "/api/tenants/current/invitations",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-actor-id": "u_alice",
            "X-Tenant-Id": "t_1",
          },
          body: JSON.stringify({
            email: "newperson@example.com",
            rbacRoleId: deleterRole.id,
          }),
        },
      );
      expect(escInviteRes.status).toBe(403);
      expect(await escInviteRes.json()).toMatchObject({
        error: { code: "PRIVILEGE_ESCALATION" },
      });
      // @strip:rbac:end

      const listInvRes = await testApp.request(
        "/api/tenants/current/invitations",
        {
          headers: { "x-actor-id": "u_owner", "X-Tenant-Id": "t_1" },
        },
      );
      expect(listInvRes.status).toBe(200);
      const listInvBody = (await listInvRes.json()) as {
        invitations: TenantInvitationDetail[];
      };
      expect(listInvBody.invitations.some((i) => i.id === pendingInv.id)).toBe(
        true,
      );

      const revokeRes = await testApp.request(
        `/api/tenants/current/invitations/${pendingInv.id}`,
        {
          method: "DELETE",
          headers: { "x-actor-id": "u_owner", "X-Tenant-Id": "t_1" },
        },
      );
      expect(revokeRes.status).toBe(200);
      expect(repo.store.invitations.some((i) => i.id === pendingInv.id)).toBe(
        false,
      );
    });
  });

  describe("Main app mount, RBAC requireTenant wiring & Hono RPC typing", () => {
    it("mounts /api/tenants in main app and enforces requireTenant() on /api/rbac/*", async () => {
      const unauthTenantRes = await app.request("/api/tenants");
      expect(unauthTenantRes.status).toBe(401);

      const rpcClient = hc<AppType>("http://localhost", {
        fetch: (input: RequestInfo | URL, init?: RequestInit) =>
          Promise.resolve(app.request(input, init)),
      });
      const rpcRes = await rpcClient.api.tenants.$get();
      expect(rpcRes.status).toBe(401);

      // @strip:rbac:start
      const rbacTestApp = new Hono<AppEnv>()
        .basePath("/api")
        .onError(handleAppError)
        .use("*", async (c, next) => {
          c.set("user", makeUser("u_1", "u1@example.com"));
          c.set("session", makeSession("u_1"));
          await next();
        })
        .route("/rbac", createRbacRoutes());

      const missingTenantOnRbacRes =
        await rbacTestApp.request("/api/rbac/roles");
      expect(missingTenantOnRbacRes.status).toBe(400);
      expect(await missingTenantOnRbacRes.json()).toEqual({
        error: {
          code: "TENANT_REQUIRED",
          message: expect.any(String),
        },
      });
      // @strip:rbac:end
    });
  });
});
