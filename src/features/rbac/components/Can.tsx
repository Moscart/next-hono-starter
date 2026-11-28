"use client";

import type { ReactNode } from "react";
import { useMe } from "@/features/auth/hooks";
import { canAccess } from "@/features/rbac/can-access";
import type { Permission } from "@/shared/permissions";

export interface CanProps {
  permission: Permission;
  fallback?: ReactNode;
  /**
   * Controls access when `RBAC_ENABLED=false` (defaults to `true`, matching
   * global pass-through; tenant-scoped mutations pass `isOwner`).
   */
  allowWhenDisabled?: boolean;
  children: ReactNode;
}

/**
 * Declarative UI permission guard backed by `useMe()` and `canAccess()`.
 * Pure UI convenience — authoritative authorization lives in Hono middleware.
 */
export function Can({
  permission,
  fallback = null,
  allowWhenDisabled = true,
  children,
}: CanProps) {
  const { data, isPending } = useMe();

  if (isPending || !data) {
    return <>{fallback}</>;
  }

  // @strip:tenant:start
  const isOwner = data.membership?.role === "owner";
  // @strip:tenant:fallback
  // const isOwner = false;
  // @strip:tenant:end

  const allowed = data.rbacEnabled
    ? canAccess({
        rbacEnabled: data.rbacEnabled,
        permissions: data.permissions,
        required: permission,
        isOwner,
      })
    : allowWhenDisabled;

  return <>{allowed ? children : fallback}</>;
}
