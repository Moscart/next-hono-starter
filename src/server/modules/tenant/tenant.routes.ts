import { zValidator } from "@hono/zod-validator";
import { Hono, type Context } from "hono";
import { getCookie } from "hono/cookie";
import { AppError, zodErrorHook } from "@/server/errors";
import { requireAuth } from "@/server/middleware/auth.middleware";
// @strip:rbac:start
import { requirePermission } from "@/server/middleware/rbac.middleware";
import { rbacService } from "@/server/modules/rbac/rbac.service";
import type { Permission } from "@/shared/permissions";
// @strip:rbac:end
import {
  ACTIVE_TENANT_COOKIE,
  clearActiveTenantCookie,
  requireTenant,
  setActiveTenantCookie,
  // @strip:rbac:start
  // @strip:rbac:fallback
  // requireTenantRole,
  // @strip:rbac:end
  type TenantMembershipLookupResult,
} from "@/server/middleware/tenant.middleware";
import type { AppEnv, MembershipContext, TenantContext } from "@/server/types";
import {
  createInvitationSchema,
  createTenantSchema,
  setActiveTenantSchema,
  updateTenantSchema,
  // @strip:rbac:start
  // @strip:rbac:fallback
  // updateMemberRoleSchema,
  // @strip:rbac:end
} from "@/shared/schemas/tenant.schema";
import { tenantService, type TenantService } from "./tenant.service";

export interface TenantRoutesDeps {
  service?: TenantService;
  findMembership?: (
    userId: string,
    tenantId: string,
  ) => Promise<TenantMembershipLookupResult | null>;
  // @strip:rbac:start
  getUserPermissions?: (
    userId: string,
    tenantId?: string,
  ) => Promise<Permission[]>;
  isRbacEnabled?: () => boolean;
  // @strip:rbac:end
}

function getAuthenticatedUser(c: Context<AppEnv>) {
  const user = c.get("user");
  if (!user) {
    throw AppError.unauthorized("Authentication required", "UNAUTHORIZED");
  }
  return user;
}

function getActiveTenant(c: Context<AppEnv>): TenantContext {
  const tenant = c.get("tenant");
  if (!tenant) {
    throw AppError.badRequest(
      "TENANT_REQUIRED",
      "Active tenant context is required",
    );
  }
  return tenant;
}

function getActiveMembership(c: Context<AppEnv>): MembershipContext {
  const membership = c.get("membership");
  if (!membership) {
    throw AppError.forbidden(
      "Membership required for this workspace",
      "NOT_TENANT_MEMBER",
    );
  }
  return membership;
}

/**
 * Creates Hono routes mounted at `/api/tenants` for workspace management,
 * membership administration, and token-based invitations.
 */
export function createTenantRoutes(deps: TenantRoutesDeps = {}) {
  const service = deps.service ?? tenantService;
  const tenantMiddleware = requireTenant({
    findMembership: deps.findMembership ?? service.getMembershipContext,
  });
  // @strip:rbac:start
  const getUserPermissions =
    deps.getUserPermissions ?? rbacService.getUserPermissions;
  // @strip:rbac:end

  return (
    new Hono<AppEnv>()
      .get("/", requireAuth(), async (c) => {
        const user = getAuthenticatedUser(c);
        const tenants = await service.listUserTenants(user.id);
        return c.json({ tenants });
      })
      .post(
        "/",
        requireAuth(),
        zValidator("json", createTenantSchema, zodErrorHook),
        async (c) => {
          const user = getAuthenticatedUser(c);
          const input = c.req.valid("json");
          const result = await service.createTenant(user.id, input);
          setActiveTenantCookie(c, result.tenant.id);
          return c.json(result, 201);
        },
      )
      .post(
        "/active",
        requireAuth(),
        zValidator("json", setActiveTenantSchema, zodErrorHook),
        async (c) => {
          const user = getAuthenticatedUser(c);
          const input = c.req.valid("json");
          const result = await service.switchActiveTenant(
            user.id,
            input.tenantId,
          );
          setActiveTenantCookie(c, result.tenant.id);
          return c.json({
            activeTenant: result.tenant,
            membership: result.membership,
          });
        },
      )
      .patch(
        "/current",
        requireAuth(),
        tenantMiddleware,
        // @strip:rbac:start
        requirePermission("tenant:update", {
          fallbackTenantRoles: ["owner"],
          getUserPermissions,
          isRbacEnabled: deps.isRbacEnabled,
        }),
        // @strip:rbac:fallback
        // requireTenantRole("owner", "admin"),
        // @strip:rbac:end
        zValidator("json", updateTenantSchema, zodErrorHook),
        async (c) => {
          const tenant = getActiveTenant(c);
          const input = c.req.valid("json");
          const updated = await service.updateTenant(tenant.id, input);
          return c.json({ tenant: updated });
        },
      )
      .delete(
        "/current",
        requireAuth(),
        tenantMiddleware,
        // @strip:rbac:start
        requirePermission("tenant:delete", {
          fallbackTenantRoles: ["owner"],
          getUserPermissions,
          isRbacEnabled: deps.isRbacEnabled,
        }),
        // @strip:rbac:fallback
        // requireTenantRole("owner"),
        // @strip:rbac:end
        async (c) => {
          const tenant = getActiveTenant(c);
          const result = await service.deleteTenant(tenant.id);
          if (getCookie(c, ACTIVE_TENANT_COOKIE) === tenant.id) {
            clearActiveTenantCookie(c);
          }
          return c.json(result);
        },
      )
      .get(
        "/current/members",
        requireAuth(),
        tenantMiddleware,
        // @strip:rbac:start
        requirePermission("member:read", {
          fallbackTenantRoles: ["owner", "member"],
          getUserPermissions,
          isRbacEnabled: deps.isRbacEnabled,
        }),
        // @strip:rbac:fallback
        // requireTenantRole("owner", "admin", "member"),
        // @strip:rbac:end
        async (c) => {
          const tenant = getActiveTenant(c);
          const members = await service.listMembers(tenant.id);
          return c.json({ members });
        },
      )
      // @strip:rbac:start
      // @strip:rbac:fallback
      // .patch(
      //   "/current/members/:userId/role",
      //   requireAuth(),
      //   tenantMiddleware,
      //   requireTenantRole("owner"),
      //   zValidator("json", updateMemberRoleSchema, zodErrorHook),
      //   async (c) => {
      //     const tenant = getActiveTenant(c);
      //     const targetUserId = c.req.param("userId");
      //     const input = c.req.valid("json");
      //     const member = await service.updateMemberRole(
      //       tenant.id,
      //       targetUserId,
      //       input.role,
      //     );
      //     return c.json({ member });
      //   },
      // )
      // @strip:rbac:end
      .delete(
        "/current/members/:userId",
        requireAuth(),
        tenantMiddleware,
        // @strip:rbac:start
        requirePermission("member:remove", {
          fallbackTenantRoles: ["owner"],
          getUserPermissions,
          isRbacEnabled: deps.isRbacEnabled,
        }),
        // @strip:rbac:fallback
        // requireTenantRole("owner", "admin"),
        // @strip:rbac:end
        async (c) => {
          const tenant = getActiveTenant(c);
          const targetUserId = c.req.param("userId");
          const result = await service.removeMember(tenant.id, targetUserId);
          return c.json(result);
        },
      )
      .get(
        "/current/invitations",
        requireAuth(),
        tenantMiddleware,
        // @strip:rbac:start
        requirePermission("member:read", {
          fallbackTenantRoles: ["owner", "member"],
          getUserPermissions,
          isRbacEnabled: deps.isRbacEnabled,
        }),
        // @strip:rbac:fallback
        // requireTenantRole("owner", "admin", "member"),
        // @strip:rbac:end
        async (c) => {
          const tenant = getActiveTenant(c);
          const invitations = await service.listInvitations(tenant.id);
          return c.json({ invitations });
        },
      )
      .post(
        "/current/invitations",
        requireAuth(),
        tenantMiddleware,
        // @strip:rbac:start
        requirePermission("member:invite", {
          fallbackTenantRoles: ["owner"],
          getUserPermissions,
          isRbacEnabled: deps.isRbacEnabled,
        }),
        // @strip:rbac:fallback
        // requireTenantRole("owner", "admin"),
        // @strip:rbac:end
        zValidator("json", createInvitationSchema, zodErrorHook),
        async (c) => {
          const user = getAuthenticatedUser(c);
          const tenant = getActiveTenant(c);
          const membership = getActiveMembership(c);
          const input = c.req.valid("json");
          const invitation = await service.createInvitation(
            tenant,
            { userId: user.id, role: membership.role },
            input,
          );
          return c.json({ invitation }, 201);
        },
      )
      .delete(
        "/current/invitations/:invitationId",
        requireAuth(),
        tenantMiddleware,
        // @strip:rbac:start
        requirePermission("member:invite", {
          fallbackTenantRoles: ["owner"],
          getUserPermissions,
          isRbacEnabled: deps.isRbacEnabled,
        }),
        // @strip:rbac:fallback
        // requireTenantRole("owner", "admin"),
        // @strip:rbac:end
        async (c) => {
          const tenant = getActiveTenant(c);
          const invitationId = c.req.param("invitationId");
          const result = await service.revokeInvitation(
            tenant.id,
            invitationId,
          );
          return c.json(result);
        },
      )
      .get("/invitations/:token", async (c) => {
        const token = c.req.param("token");
        const invitation = await service.getInvitationPreview(token);
        return c.json({ invitation });
      })
      .post("/invitations/:token/accept", requireAuth(), async (c) => {
        const user = getAuthenticatedUser(c);
        const token = c.req.param("token");
        const result = await service.acceptInvitation(token, user);
        setActiveTenantCookie(c, result.tenant.id);
        return c.json(result);
      })
  );
}

export const tenantRoutes = createTenantRoutes();
