import type { MiddlewareHandler } from "hono";
import { getFeatures } from "@/config/features";
// @strip:tenant:start
import type { TenantMemberRole } from "@/db/schema/tenant.schema";
// @strip:tenant:end
import { AppError } from "@/server/errors";
import { rbacService } from "@/server/modules/rbac/rbac.service";
import type { AppEnv } from "@/server/types";
import type { Permission } from "@/shared/permissions";

export interface RequirePermissionOptions {
  // @strip:tenant:start
  fallbackTenantRoles?: TenantMemberRole[];
  // @strip:tenant:end
  tenantScoped?: boolean;
  getUserPermissions?: (
    userId: string,
    tenantId?: string,
  ) => Promise<Permission[]>;
  isRbacEnabled?: () => boolean;
}

/**
 * Rejects requests to RBAC management endpoints with `403 RBAC_DISABLED`
 * whenever `RBAC_ENABLED=false`.
 */
export function requireRbacEnabled(
  isRbacEnabled: () => boolean = () => getFeatures().rbacEnabled,
): MiddlewareHandler<AppEnv> {
  return async (_c, next) => {
    if (!isRbacEnabled()) {
      throw AppError.forbidden(
        "RBAC management is disabled while RBAC_ENABLED=false",
        "RBAC_DISABLED",
      );
    }

    await next();
  };
}

/**
 * Authorizes an authenticated user against `permission`.
 * - In Mode 1 (tenant-scoped), workspace `owner` always passes and when
 *   `RBAC_ENABLED=false` falls back to `options.fallbackTenantRoles` (default `["owner"]`).
 * - On global routes (or Mode 3), passes through when `RBAC_ENABLED=false`,
 *   otherwise checks DB permissions.
 */
export function requirePermission(
  permission: Permission,
  options: RequirePermissionOptions = {},
): MiddlewareHandler<AppEnv> {
  const resolvePermissions =
    options.getUserPermissions ?? rbacService.getUserPermissions;
  const checkRbacEnabled =
    options.isRbacEnabled ?? (() => getFeatures().rbacEnabled);

  return async (c, next) => {
    const user = c.get("user");
    if (!user) {
      throw AppError.unauthorized("Authentication required", "UNAUTHORIZED");
    }

    // @strip:tenant:start
    const isTenantScoped = options.tenantScoped ?? true;
    if (isTenantScoped) {
      const tenant = c.get("tenant");
      if (!tenant) {
        throw AppError.badRequest(
          "TENANT_REQUIRED",
          "Active tenant context is required",
        );
      }

      const membership = c.get("membership");
      if (
        !membership ||
        membership.tenantId !== tenant.id ||
        membership.userId !== user.id
      ) {
        throw AppError.forbidden(
          "Membership required for this workspace",
          "NOT_TENANT_MEMBER",
        );
      }

      if (membership.role === "owner") {
        await next();
        return;
      }

      if (!checkRbacEnabled()) {
        const fallbackRoles = options.fallbackTenantRoles ?? ["owner"];
        if (!fallbackRoles.includes(membership.role)) {
          throw AppError.forbidden(
            "Insufficient workspace role for this action",
            "FORBIDDEN",
          );
        }

        await next();
        return;
      }

      const permissions = await resolvePermissions(user.id, tenant.id);
      if (!permissions.includes(permission)) {
        throw AppError.forbidden(
          `Missing required permission: ${permission}`,
          "FORBIDDEN",
        );
      }

      await next();
      return;
    }

    if (!checkRbacEnabled()) {
      await next();
      return;
    }

    const globalPermissions = await resolvePermissions(user.id);
    if (!globalPermissions.includes(permission)) {
      throw AppError.forbidden(
        `Missing required permission: ${permission}`,
        "FORBIDDEN",
      );
    }

    await next();
    // @strip:tenant:fallback
    // void options.tenantScoped;
    //
    // if (!checkRbacEnabled()) {
    //   await next();
    //   return;
    // }
    //
    // const permissions = await resolvePermissions(user.id);
    // if (!permissions.includes(permission)) {
    //   throw AppError.forbidden(
    //     `Missing required permission: ${permission}`,
    //     "FORBIDDEN",
    //   );
    // }
    //
    // await next();
    // @strip:tenant:end
  };
}
