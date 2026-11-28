// @strip:tenant:start
/**
 * Ensures global RBAC system roles exist.
 * No-op when multi-tenancy is enabled (Mode 1); active in Global + RBAC mode (Mode 3).
 */
export async function ensureGlobalSystemRoles(): Promise<void> {
  return;
}

/**
 * Bootstraps global RBAC roles for newly registered users.
 * No-op when multi-tenancy is enabled (Mode 1); assigns Admin to the first
 * global user and Member to subsequent users in Mode 3.
 */
export async function bootstrapGlobalUser(userId: string): Promise<void> {
  void userId;
}
// @strip:tenant:fallback
// import { rbacService } from "./rbac.service";
//
// /**
//  * Ensures global RBAC system roles exist in Global + RBAC mode (Mode 3).
//  */
// export async function ensureGlobalSystemRoles(): Promise<void> {
//   await rbacService.ensureGlobalSystemRoles();
// }
//
// /**
//  * Assigns Admin to the first global user and Member to subsequent users in Mode 3.
//  */
// export async function bootstrapGlobalUser(userId: string): Promise<void> {
//   await rbacService.bootstrapGlobalUser(userId);
// }
// @strip:tenant:end
