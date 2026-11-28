import { zValidator } from "@hono/zod-validator";
import { Hono, type Context } from "hono";
import { AppError, zodErrorHook } from "@/server/errors";
import { requireAuth } from "@/server/middleware/auth.middleware";
// @strip:tenant:start
import { requireTenant } from "@/server/middleware/tenant.middleware";
// @strip:tenant:end
import {
  requirePermission,
  requireRbacEnabled,
} from "@/server/middleware/rbac.middleware";
import type { AppEnv } from "@/server/types";
import {
  assignUserRolesSchema,
  createRoleSchema,
  updateRoleSchema,
} from "@/shared/schemas/rbac.schema";
import {
  rbacService,
  type RbacActorContext,
  type RbacService,
} from "./rbac.service";

export interface RbacRoutesDeps {
  service?: RbacService;
}

function getTenantScope(c: Context<AppEnv>): {
  tenantId: string | undefined;
  isOwner: boolean;
} {
  // @strip:tenant:start
  const tenantId = c.get("tenant")?.id;
  if (!tenantId) {
    throw AppError.badRequest(
      "TENANT_REQUIRED",
      "Active tenant context is required",
    );
  }
  return {
    tenantId,
    isOwner: c.get("membership")?.role === "owner",
  };
  // @strip:tenant:fallback
  // void c;
  // return {
  //   tenantId: undefined,
  //   isOwner: false,
  // };
  // @strip:tenant:end
}

function getActorContext(c: Context<AppEnv>): RbacActorContext {
  const user = c.get("user");
  if (!user) {
    throw AppError.unauthorized();
  }

  // @strip:tenant:start
  const { tenantId, isOwner } = getTenantScope(c);
  return {
    userId: user.id,
    tenantId,
    isOwner,
  };
  // @strip:tenant:fallback
  // void getTenantScope;
  // return {
  //   userId: user.id,
  // };
  // @strip:tenant:end
}

export function createRbacRoutes(deps: RbacRoutesDeps = {}) {
  const service = deps.service ?? rbacService;

  return (
    new Hono<AppEnv>()
      .use("*", requireAuth())
      .use("*", requireRbacEnabled())
      // @strip:tenant:start
      .use("*", requireTenant())
      // @strip:tenant:end
      .get(
        "/roles",
        requirePermission("role:read", {
          getUserPermissions: service.getUserPermissions,
        }),
        async (c) => {
          const { tenantId } = getTenantScope(c);
          const roles = await service.listRoles(tenantId);
          return c.json({ roles });
        },
      )
      .post(
        "/roles",
        requirePermission("role:manage", {
          getUserPermissions: service.getUserPermissions,
        }),
        zValidator("json", createRoleSchema, zodErrorHook),
        async (c) => {
          const input = c.req.valid("json");
          const role = await service.createRole(input, getActorContext(c));
          return c.json({ role }, 201);
        },
      )
      .patch(
        "/roles/:roleId",
        requirePermission("role:manage", {
          getUserPermissions: service.getUserPermissions,
        }),
        zValidator("json", updateRoleSchema, zodErrorHook),
        async (c) => {
          const roleId = c.req.param("roleId");
          const input = c.req.valid("json");
          const role = await service.updateRole(
            roleId,
            input,
            getActorContext(c),
          );
          return c.json({ role });
        },
      )
      .delete(
        "/roles/:roleId",
        requirePermission("role:manage", {
          getUserPermissions: service.getUserPermissions,
        }),
        async (c) => {
          const roleId = c.req.param("roleId");
          const result = await service.deleteRole(roleId, getActorContext(c));
          return c.json(result);
        },
      )
      .get(
        "/assignments",
        requirePermission("user:read", {
          getUserPermissions: service.getUserPermissions,
        }),
        async (c) => {
          const { tenantId } = getTenantScope(c);
          const assignments = await service.listAssignments(tenantId);
          return c.json({ assignments });
        },
      )
      .put(
        "/assignments/:userId",
        requirePermission("user_role:assign", {
          getUserPermissions: service.getUserPermissions,
        }),
        zValidator("json", assignUserRolesSchema, zodErrorHook),
        async (c) => {
          const targetUserId = c.req.param("userId");
          const input = c.req.valid("json");
          const assignment = await service.setUserRoles(
            targetUserId,
            input.roleIds,
            getActorContext(c),
          );
          return c.json({ assignment });
        },
      )
  );
}

export const rbacRoutes = createRbacRoutes();
