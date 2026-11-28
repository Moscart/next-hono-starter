import type { Context, MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { AppError } from "@/server/errors";
import { tenantRepository } from "@/server/modules/tenant/tenant.repository";
import type { AppEnv, MembershipContext, TenantContext } from "@/server/types";
import type { TenantMemberRole } from "@/db/schema/tenant.schema";

export const ACTIVE_TENANT_COOKIE = "active_tenant_id";

export interface TenantMembershipLookupResult {
  tenant: TenantContext;
  membership: MembershipContext;
}

export interface RequireTenantOptions {
  findMembership?: (
    userId: string,
    tenantId: string,
  ) => Promise<TenantMembershipLookupResult | null>;
}

/**
 * Extracts the requested tenant ID from `X-Tenant-Id` header or falls back to
 * the `active_tenant_id` cookie in raw Web Standard `Headers`.
 */
export function extractRequestedTenantIdFromHeaders(
  headers: Headers,
): string | undefined {
  const headerTenantId = headers.get("x-tenant-id")?.trim();
  if (headerTenantId) {
    return headerTenantId;
  }

  const cookieHeader = headers.get("cookie");
  if (!cookieHeader) {
    return undefined;
  }

  for (const part of cookieHeader.split(";")) {
    const eqIndex = part.indexOf("=");
    if (eqIndex === -1) {
      continue;
    }
    const key = part.slice(0, eqIndex).trim();
    if (key !== ACTIVE_TENANT_COOKIE) {
      continue;
    }
    const rawValue = part.slice(eqIndex + 1).trim();
    if (!rawValue) {
      return undefined;
    }
    try {
      return decodeURIComponent(rawValue);
    } catch {
      return rawValue;
    }
  }

  return undefined;
}

/**
 * Sets the `active_tenant_id` HTTP-only cookie on the Hono response.
 */
export function setActiveTenantCookie(
  c: Context<AppEnv>,
  tenantId: string,
): void {
  setCookie(c, ACTIVE_TENANT_COOKIE, tenantId, {
    httpOnly: true,
    sameSite: "Lax",
    path: "/",
    secure: process.env.NODE_ENV === "production",
  });
}

/**
 * Clears the `active_tenant_id` cookie on the Hono response.
 */
export function clearActiveTenantCookie(c: Context<AppEnv>): void {
  deleteCookie(c, ACTIVE_TENANT_COOKIE, {
    httpOnly: true,
    sameSite: "Lax",
    path: "/",
    secure: process.env.NODE_ENV === "production",
  });
}

/**
 * Resolves the active tenant from `X-Tenant-Id` (preferred) or `active_tenant_id`
 * cookie, verifies membership in PostgreSQL, and attaches `tenant` and
 * `membership` to Hono context.
 */
export function requireTenant(
  options: RequireTenantOptions = {},
): MiddlewareHandler<AppEnv> {
  const findMembership =
    options.findMembership ?? tenantRepository.findTenantAndMembership;

  return async (c, next) => {
    const user = c.get("user");
    if (!user) {
      throw AppError.unauthorized("Authentication required", "UNAUTHORIZED");
    }

    if (c.get("tenant") === undefined || c.get("membership") === undefined) {
      const headerTenantId = c.req.header("x-tenant-id")?.trim();
      const cookieTenantId = getCookie(c, ACTIVE_TENANT_COOKIE)?.trim();
      const requestedTenantId = headerTenantId || cookieTenantId;

      if (!requestedTenantId) {
        throw AppError.badRequest(
          "TENANT_REQUIRED",
          "Active tenant context is required",
        );
      }

      const resolved = await findMembership(user.id, requestedTenantId);
      if (!resolved) {
        throw AppError.forbidden(
          "Membership required for this workspace",
          "NOT_TENANT_MEMBER",
        );
      }

      c.set("tenant", resolved.tenant);
      c.set("membership", resolved.membership);
    } else {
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
    }

    await next();
  };
}

/**
 * Enforces that the authenticated member holds one of the allowed workspace
 * `roles` on the active tenant.
 */
export function requireTenantRole(
  ...roles: TenantMemberRole[]
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const user = c.get("user");
    if (!user) {
      throw AppError.unauthorized("Authentication required", "UNAUTHORIZED");
    }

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

    if (!roles.includes(membership.role)) {
      throw AppError.forbidden(
        "Insufficient workspace role for this action",
        "FORBIDDEN",
      );
    }

    await next();
  };
}
