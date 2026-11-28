import { getFeatures } from "@/config/features";
import { AppError } from "@/server/errors";
// @strip:tenant:start
import { ALL_PERMISSIONS, type Permission } from "@/shared/permissions";
// @strip:tenant:fallback
// import type { Permission } from "@/shared/permissions";
// @strip:tenant:end
import type {
  CreateRoleInput,
  UpdateRoleInput,
} from "@/shared/schemas/rbac.schema";
import {
  rbacRepository,
  type RbacRepository,
  type RoleSummary,
  type RoleWithPermissions,
  type UserRoleAssignment,
} from "./rbac.repository";

export const GLOBAL_ADMIN_PERMISSIONS: readonly Permission[] = [
  "role:read",
  "role:manage",
  "user:read",
  "user_role:assign",
];

export const GLOBAL_MEMBER_PERMISSIONS: readonly Permission[] = [
  "role:read",
  "user:read",
];

// @strip:tenant:start
export const TENANT_ADMIN_PERMISSIONS: readonly Permission[] =
  ALL_PERMISSIONS.filter((permission) => permission !== "tenant:delete");

export const TENANT_MEMBER_PERMISSIONS: readonly Permission[] = [
  "member:read",
  "role:read",
  "user:read",
];
// @strip:tenant:end

export interface RbacActorContext {
  userId: string;
  // @strip:tenant:start
  tenantId?: string;
  isOwner?: boolean;
  // @strip:tenant:end
}

export interface MeRbacState {
  rbacEnabled: boolean;
  roles: RoleSummary[];
  permissions: Permission[];
}

export type GetMeRbacStateFn = (
  userId: string,
  requestedTenantId?: string,
) => Promise<MeRbacState>;

function slugifyRoleName(name: string): string {
  const slug = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "role";
}

function dedupePermissions(permissions: readonly Permission[]): Permission[] {
  return Array.from(new Set(permissions));
}

function dedupeIds(ids: readonly string[]): string[] {
  return Array.from(new Set(ids));
}

// @strip:tenant:start
function requireTenantId(tenantId: string | undefined): string {
  if (!tenantId) {
    throw AppError.badRequest(
      "TENANT_REQUIRED",
      "Active tenant context is required",
    );
  }
  return tenantId;
}
// @strip:tenant:end

export function extractRequestedTenantId(headers: Headers): string | undefined {
  // @strip:tenant:start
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
    if (key === "active_tenant_id") {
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
  }

  return undefined;
  // @strip:tenant:fallback
  // void headers;
  // return undefined;
  // @strip:tenant:end
}

async function assertPermissionsHeldByActor(
  repo: RbacRepository,
  actor: RbacActorContext,
  requestedPermissions: readonly Permission[],
  message: string,
): Promise<void> {
  // @strip:tenant:start
  if (actor.isOwner) {
    return;
  }
  // @strip:tenant:end

  if (requestedPermissions.length === 0) {
    return;
  }

  // @strip:tenant:start
  const actorPermissions = await repo.getUserPermissions(
    actor.userId,
    requireTenantId(actor.tenantId),
  );
  // @strip:tenant:fallback
  // const actorPermissions = await repo.getUserPermissions(actor.userId);
  // @strip:tenant:end

  const heldSet = new Set(actorPermissions);
  const missingPermissions = requestedPermissions.filter(
    (permission) => !heldSet.has(permission),
  );

  if (missingPermissions.length > 0) {
    throw AppError.forbidden(message, "PRIVILEGE_ESCALATION", {
      missingPermissions,
    });
  }
}

export function createRbacService(
  repo: RbacRepository = rbacRepository,
  isRbacEnabled: () => boolean = () => getFeatures().rbacEnabled,
) {
  const service = {
    async getUserPermissions(
      userId: string,
      tenantId?: string,
    ): Promise<Permission[]> {
      return repo.getUserPermissions(userId, tenantId);
    },

    async getUserRoles(
      userId: string,
      tenantId?: string,
    ): Promise<RoleSummary[]> {
      return repo.getUserRoles(userId, tenantId);
    },

    async listRoles(tenantId?: string): Promise<RoleWithPermissions[]> {
      return repo.listRoles(tenantId);
    },

    async createRole(
      input: CreateRoleInput,
      actor: RbacActorContext,
    ): Promise<RoleWithPermissions> {
      const permissions = dedupePermissions(input.permissions as Permission[]);
      await assertPermissionsHeldByActor(
        repo,
        actor,
        permissions,
        "Cannot grant permissions you do not hold",
      );

      const slug = slugifyRoleName(input.name);
      // @strip:tenant:start
      const tenantId = requireTenantId(actor.tenantId);
      const existing = await repo.findRoleBySlug(slug, tenantId);
      // @strip:tenant:fallback
      // const existing = await repo.findRoleBySlug(slug);
      // @strip:tenant:end
      if (existing) {
        throw AppError.conflict(
          "ROLE_ALREADY_EXISTS",
          `A role with slug "${slug}" already exists`,
        );
      }

      return repo.createRole({
        // @strip:tenant:start
        tenantId,
        // @strip:tenant:end
        name: input.name,
        slug,
        description: input.description ?? null,
        isSystem: false,
        permissions,
      });
    },

    async updateRole(
      roleId: string,
      input: UpdateRoleInput,
      actor: RbacActorContext,
    ): Promise<RoleWithPermissions> {
      // @strip:tenant:start
      const tenantId = requireTenantId(actor.tenantId);
      const existing = await repo.findRoleById(roleId, tenantId);
      // @strip:tenant:fallback
      // const existing = await repo.findRoleById(roleId);
      // @strip:tenant:end
      if (!existing) {
        throw AppError.notFound("Role not found", "ROLE_NOT_FOUND");
      }

      const permissions =
        input.permissions !== undefined
          ? dedupePermissions(input.permissions as Permission[])
          : undefined;

      if (permissions !== undefined) {
        await assertPermissionsHeldByActor(
          repo,
          actor,
          permissions,
          "Cannot grant permissions you do not hold",
        );
      }

      let nextSlug: string | undefined;
      if (input.name !== undefined && !existing.isSystem) {
        const candidateSlug = slugifyRoleName(input.name);
        if (candidateSlug !== existing.slug) {
          // @strip:tenant:start
          const conflict = await repo.findRoleBySlug(candidateSlug, tenantId);
          // @strip:tenant:fallback
          // const conflict = await repo.findRoleBySlug(candidateSlug);
          // @strip:tenant:end
          if (conflict && conflict.id !== existing.id) {
            throw AppError.conflict(
              "ROLE_ALREADY_EXISTS",
              `A role with slug "${candidateSlug}" already exists`,
            );
          }
          nextSlug = candidateSlug;
        }
      }

      // @strip:tenant:start
      const updated = await repo.updateRole(
        roleId,
        {
          name: input.name,
          slug: nextSlug,
          description: input.description,
          permissions,
        },
        tenantId,
      );
      // @strip:tenant:fallback
      // const updated = await repo.updateRole(roleId, {
      //   name: input.name,
      //   slug: nextSlug,
      //   description: input.description,
      //   permissions,
      // });
      // @strip:tenant:end

      if (!updated) {
        throw AppError.notFound("Role not found", "ROLE_NOT_FOUND");
      }

      return updated;
    },

    async deleteRole(
      roleId: string,
      actorOrTenantId?: RbacActorContext | string,
    ): Promise<{ success: true; roleId: string }> {
      // @strip:tenant:start
      const tenantId = requireTenantId(
        typeof actorOrTenantId === "string"
          ? actorOrTenantId
          : actorOrTenantId?.tenantId,
      );
      const existing = await repo.findRoleById(roleId, tenantId);
      // @strip:tenant:fallback
      // void actorOrTenantId;
      // const existing = await repo.findRoleById(roleId);
      // @strip:tenant:end
      if (!existing) {
        throw AppError.notFound("Role not found", "ROLE_NOT_FOUND");
      }

      if (existing.isSystem) {
        throw AppError.badRequest(
          "SYSTEM_ROLE_IMMUTABLE",
          "System roles cannot be deleted",
        );
      }

      // @strip:tenant:start
      const deleted = await repo.deleteRole(roleId, tenantId);
      // @strip:tenant:fallback
      // const deleted = await repo.deleteRole(roleId);
      // @strip:tenant:end
      if (!deleted) {
        throw AppError.notFound("Role not found", "ROLE_NOT_FOUND");
      }

      return { success: true, roleId };
    },

    async listAssignments(tenantId?: string): Promise<UserRoleAssignment[]> {
      // @strip:tenant:start
      return repo.listTenantMemberAssignments(requireTenantId(tenantId));
      // @strip:tenant:fallback
      // void tenantId;
      // return repo.listGlobalUserAssignments();
      // @strip:tenant:end
    },

    async setUserRoles(
      targetUserId: string,
      roleIds: string[],
      actor: RbacActorContext,
    ): Promise<UserRoleAssignment> {
      const dedupedRoleIds = dedupeIds(roleIds);

      // @strip:tenant:start
      const tenantId = requireTenantId(actor.tenantId);
      const targetMembership = await repo.findTenantMembership(
        targetUserId,
        tenantId,
      );
      if (!targetMembership) {
        throw AppError.notFound(
          "Target user is not a member of this workspace",
          "TENANT_MEMBER_NOT_FOUND",
        );
      }

      if (targetMembership.role === "owner" && !actor.isOwner) {
        throw AppError.forbidden(
          "Cannot modify roles of the workspace owner",
          "PRIVILEGE_ESCALATION",
          { targetUserId },
        );
      }

      const targetRoles = await repo.findRolesByIds(dedupedRoleIds, tenantId);
      if (targetRoles.length !== dedupedRoleIds.length) {
        throw AppError.badRequest(
          "INVALID_ROLE_IDS",
          "One or more role IDs do not belong to this workspace",
        );
      }

      const assignedPermissions = dedupePermissions(
        targetRoles.flatMap((role) => role.permissions),
      );
      await assertPermissionsHeldByActor(
        repo,
        actor,
        assignedPermissions,
        "Cannot assign roles containing permissions you do not hold",
      );

      await repo.replaceUserRoles(targetUserId, dedupedRoleIds, tenantId);
      const assignments = await repo.listTenantMemberAssignments(tenantId);
      const updated = assignments.find(
        (assignment) => assignment.user.id === targetUserId,
      );
      if (!updated) {
        throw AppError.notFound(
          "Target user is not a member of this workspace",
          "TENANT_MEMBER_NOT_FOUND",
        );
      }
      return updated;
      // @strip:tenant:fallback
      // const exists = await repo.userExists(targetUserId);
      // if (!exists) {
      //   throw AppError.notFound("Target user not found", "USER_NOT_FOUND");
      // }
      //
      // const targetRoles = await repo.findRolesByIds(dedupedRoleIds);
      // if (targetRoles.length !== dedupedRoleIds.length) {
      //   throw AppError.badRequest(
      //     "INVALID_ROLE_IDS",
      //     "One or more role IDs do not exist",
      //   );
      // }
      //
      // const assignedPermissions = dedupePermissions(
      //   targetRoles.flatMap((role) => role.permissions),
      // );
      // await assertPermissionsHeldByActor(
      //   repo,
      //   actor,
      //   assignedPermissions,
      //   "Cannot assign roles containing permissions you do not hold",
      // );
      //
      // await repo.replaceUserRoles(targetUserId, dedupedRoleIds);
      // const assignments = await repo.listGlobalUserAssignments();
      // const updated = assignments.find(
      //   (assignment) => assignment.user.id === targetUserId,
      // );
      // if (!updated) {
      //   throw AppError.notFound("Target user not found", "USER_NOT_FOUND");
      // }
      // return updated;
      // @strip:tenant:end
    },

    // @strip:tenant:start
    async seedDefaultTenantRoles(tenantId: string): Promise<{
      adminRole: RoleWithPermissions;
      memberRole: RoleWithPermissions;
    }> {
      const adminRole = await repo.ensureSystemRole({
        tenantId,
        name: "Admin",
        slug: "admin",
        description:
          "Workspace administrator with all permissions except workspace deletion.",
        isSystem: true,
        permissions: [...TENANT_ADMIN_PERMISSIONS],
      });

      const memberRole = await repo.ensureSystemRole({
        tenantId,
        name: "Member",
        slug: "member",
        description: "Standard workspace member with read access.",
        isSystem: true,
        permissions: [...TENANT_MEMBER_PERMISSIONS],
      });

      return { adminRole, memberRole };
    },

    async assignDefaultTenantMemberRole(
      userId: string,
      tenantId: string,
      preferredRoleId?: string | null,
    ): Promise<RoleSummary> {
      if (preferredRoleId) {
        const preferred = await repo.findRoleById(preferredRoleId, tenantId);
        if (preferred) {
          await repo.assignUserRole(userId, preferred.id, tenantId);
          return {
            id: preferred.id,
            name: preferred.name,
            slug: preferred.slug,
            isSystem: preferred.isSystem,
          };
        }
      }

      let memberRole = await repo.findRoleBySlug("member", tenantId);
      if (!memberRole) {
        ({ memberRole } = await service.seedDefaultTenantRoles(tenantId));
      }

      await repo.assignUserRole(userId, memberRole.id, tenantId);
      return {
        id: memberRole.id,
        name: memberRole.name,
        slug: memberRole.slug,
        isSystem: memberRole.isSystem,
      };
    },
    // @strip:tenant:end

    async ensureGlobalSystemRoles(): Promise<{
      adminRole: RoleWithPermissions;
      memberRole: RoleWithPermissions;
    }> {
      const adminRole = await repo.ensureSystemRole({
        name: "Admin",
        slug: "admin",
        description:
          "Global administrator with full access to roles, users, and assignments.",
        isSystem: true,
        permissions: [...GLOBAL_ADMIN_PERMISSIONS],
      });

      const memberRole = await repo.ensureSystemRole({
        name: "Member",
        slug: "member",
        description: "Standard user with read access to roles and users.",
        isSystem: true,
        permissions: [...GLOBAL_MEMBER_PERMISSIONS],
      });

      return { adminRole, memberRole };
    },

    async bootstrapGlobalUser(userId: string): Promise<RoleWithPermissions> {
      const { adminRole, memberRole } = await service.ensureGlobalSystemRoles();
      const totalUsers = await repo.countUsers();
      const assignedRole = totalUsers <= 1 ? adminRole : memberRole;
      await repo.assignUserRole(userId, assignedRole.id);
      return assignedRole;
    },

    async getMeRbacState(
      userId: string,
      requestedTenantId?: string,
    ): Promise<MeRbacState> {
      if (!isRbacEnabled()) {
        return {
          rbacEnabled: false,
          roles: [],
          permissions: [],
        };
      }

      // @strip:tenant:start
      const memberships = await repo.listUserMemberships(userId);
      if (memberships.length === 0) {
        return {
          rbacEnabled: true,
          roles: [],
          permissions: [],
        };
      }

      const activeMembership =
        (requestedTenantId
          ? memberships.find((m) => m.tenantId === requestedTenantId)
          : undefined) ?? memberships[0];

      if (!activeMembership) {
        return {
          rbacEnabled: true,
          roles: [],
          permissions: [],
        };
      }

      const roles = await repo.getUserRoles(userId, activeMembership.tenantId);
      const permissions =
        activeMembership.role === "owner"
          ? [...ALL_PERMISSIONS]
          : await repo.getUserPermissions(userId, activeMembership.tenantId);

      return {
        rbacEnabled: true,
        roles,
        permissions,
      };
      // @strip:tenant:fallback
      // void requestedTenantId;
      // const [roles, permissions] = await Promise.all([
      //   repo.getUserRoles(userId),
      //   repo.getUserPermissions(userId),
      // ]);
      //
      // return {
      //   rbacEnabled: true,
      //   roles,
      //   permissions,
      // };
      // @strip:tenant:end
    },
  };

  return service;
}

export type RbacService = ReturnType<typeof createRbacService>;

export const rbacService = createRbacService();
