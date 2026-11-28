import type { Permission } from "@/shared/permissions";

export interface CanAccessInput {
  rbacEnabled: boolean;
  permissions: readonly Permission[];
  required: Permission;
  isOwner?: boolean;
}

/**
 * Evaluates UI-level RBAC access. Returns `true` when RBAC is disabled or the
 * user is a workspace owner; otherwise checks whether `required` is held.
 * Pure UI convenience — authoritative authorization happens in Hono middleware.
 */
export function canAccess({
  rbacEnabled,
  permissions,
  required,
  isOwner = false,
}: CanAccessInput): boolean {
  if (!rbacEnabled) {
    return true;
  }

  if (isOwner) {
    return true;
  }

  return permissions.includes(required);
}
