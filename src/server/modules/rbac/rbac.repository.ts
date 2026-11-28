import { asc, count, desc, eq, inArray } from "drizzle-orm";
// @strip:tenant:start
import { and } from "drizzle-orm";
// @strip:tenant:fallback
// import { sql } from "drizzle-orm";
// @strip:tenant:end
import {
  getDb,
  rolePermissions,
  roles,
  userRoles,
  users,
  type Database,
} from "@/db";
// @strip:tenant:start
import {
  tenantMembers,
  type TenantMemberRole,
} from "@/db/schema/tenant.schema";
import { AppError } from "@/server/errors";
// @strip:tenant:end
import { isValidPermission, type Permission } from "@/shared/permissions";

export interface RoleRecord {
  id: string;
  // @strip:tenant:start
  tenantId: string;
  // @strip:tenant:end
  name: string;
  slug: string;
  description: string | null;
  isSystem: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface RoleWithPermissions extends RoleRecord {
  permissions: Permission[];
}

export interface RoleSummary {
  id: string;
  name: string;
  slug: string;
  isSystem: boolean;
}

export interface UserRoleAssignment {
  user: {
    id: string;
    name: string;
    email: string;
    image: string | null;
  };
  // @strip:tenant:start
  membershipRole: TenantMemberRole;
  // @strip:tenant:end
  roles: RoleSummary[];
}

export interface CreateRoleRepoInput {
  // @strip:tenant:start
  tenantId?: string;
  // @strip:tenant:end
  name: string;
  slug: string;
  description: string | null;
  isSystem?: boolean;
  permissions: Permission[];
}

export interface UpdateRoleRepoInput {
  name?: string;
  slug?: string;
  description?: string | null;
  permissions?: Permission[];
}

// @strip:tenant:start
export interface TenantMembershipRecord {
  id: string;
  tenantId: string;
  userId: string;
  role: TenantMemberRole;
}
// @strip:tenant:end

export interface RbacRepository {
  getUserPermissions(userId: string, tenantId?: string): Promise<Permission[]>;
  getUserRoles(userId: string, tenantId?: string): Promise<RoleSummary[]>;
  listRoles(tenantId?: string): Promise<RoleWithPermissions[]>;
  findRoleById(
    roleId: string,
    tenantId?: string,
  ): Promise<RoleWithPermissions | null>;
  findRoleBySlug(
    slug: string,
    tenantId?: string,
  ): Promise<RoleWithPermissions | null>;
  findRolesByIds(
    roleIds: string[],
    tenantId?: string,
  ): Promise<RoleWithPermissions[]>;
  createRole(input: CreateRoleRepoInput): Promise<RoleWithPermissions>;
  ensureSystemRole(input: CreateRoleRepoInput): Promise<RoleWithPermissions>;
  updateRole(
    roleId: string,
    input: UpdateRoleRepoInput,
    tenantId?: string,
  ): Promise<RoleWithPermissions | null>;
  deleteRole(roleId: string, tenantId?: string): Promise<boolean>;
  replaceUserRoles(
    userId: string,
    roleIds: string[],
    tenantId?: string,
  ): Promise<void>;
  assignUserRole(
    userId: string,
    roleId: string,
    tenantId?: string,
  ): Promise<void>;
  assignBootstrapGlobalRole(
    userId: string,
    adminRoleId: string,
    memberRoleId: string,
  ): Promise<"admin" | "member">;
  userExists(userId: string): Promise<boolean>;
  countUsers(): Promise<number>;
  // @strip:tenant:start
  listTenantMemberAssignments(tenantId: string): Promise<UserRoleAssignment[]>;
  findTenantMembership(
    userId: string,
    tenantId: string,
  ): Promise<TenantMembershipRecord | null>;
  listUserMemberships(userId: string): Promise<TenantMembershipRecord[]>;
  // @strip:tenant:fallback
  // listGlobalUserAssignments(): Promise<UserRoleAssignment[]>;
  // @strip:tenant:end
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

function dedupeValidPermissions(values: readonly string[]): Permission[] {
  const unique = new Set<Permission>();
  for (const value of values) {
    if (isValidPermission(value)) {
      unique.add(value);
    }
  }
  return Array.from(unique);
}

async function attachPermissionsToRoles(
  db: Database,
  roleRows: RoleRecord[],
): Promise<RoleWithPermissions[]> {
  if (roleRows.length === 0) {
    return [];
  }

  const roleIds = roleRows.map((row) => row.id);
  const permRows = await db
    .select({
      roleId: rolePermissions.roleId,
      permission: rolePermissions.permission,
    })
    .from(rolePermissions)
    .where(inArray(rolePermissions.roleId, roleIds));

  const permsByRole = new Map<string, Permission[]>();
  for (const permRow of permRows) {
    if (!isValidPermission(permRow.permission)) {
      continue;
    }
    const existing = permsByRole.get(permRow.roleId) ?? [];
    if (!existing.includes(permRow.permission)) {
      existing.push(permRow.permission);
    }
    permsByRole.set(permRow.roleId, existing);
  }

  return roleRows.map((role) => ({
    ...role,
    permissions: permsByRole.get(role.id) ?? [],
  }));
}

export function createRbacRepository(
  dbProvider: () => Database = getDb,
): RbacRepository {
  const repo: RbacRepository = {
    async getUserPermissions(userId, tenantId) {
      const db = dbProvider();
      // @strip:tenant:start
      const resolvedTenantId = requireTenantId(tenantId);
      const rows = await db
        .selectDistinct({ permission: rolePermissions.permission })
        .from(userRoles)
        .innerJoin(roles, eq(userRoles.roleId, roles.id))
        .innerJoin(rolePermissions, eq(roles.id, rolePermissions.roleId))
        .where(
          and(
            eq(userRoles.userId, userId),
            eq(userRoles.tenantId, resolvedTenantId),
            eq(roles.tenantId, resolvedTenantId),
          ),
        );
      // @strip:tenant:fallback
      // void tenantId;
      // const rows = await db
      //   .selectDistinct({ permission: rolePermissions.permission })
      //   .from(userRoles)
      //   .innerJoin(roles, eq(userRoles.roleId, roles.id))
      //   .innerJoin(rolePermissions, eq(roles.id, rolePermissions.roleId))
      //   .where(eq(userRoles.userId, userId));
      // @strip:tenant:end

      return dedupeValidPermissions(rows.map((row) => row.permission));
    },

    async getUserRoles(userId, tenantId) {
      const db = dbProvider();
      // @strip:tenant:start
      const resolvedTenantId = requireTenantId(tenantId);
      return db
        .select({
          id: roles.id,
          name: roles.name,
          slug: roles.slug,
          isSystem: roles.isSystem,
        })
        .from(userRoles)
        .innerJoin(roles, eq(userRoles.roleId, roles.id))
        .where(
          and(
            eq(userRoles.userId, userId),
            eq(userRoles.tenantId, resolvedTenantId),
            eq(roles.tenantId, resolvedTenantId),
          ),
        )
        .orderBy(desc(roles.isSystem), asc(roles.name));
      // @strip:tenant:fallback
      // void tenantId;
      // return db
      //   .select({
      //     id: roles.id,
      //     name: roles.name,
      //     slug: roles.slug,
      //     isSystem: roles.isSystem,
      //   })
      //   .from(userRoles)
      //   .innerJoin(roles, eq(userRoles.roleId, roles.id))
      //   .where(eq(userRoles.userId, userId))
      //   .orderBy(desc(roles.isSystem), asc(roles.name));
      // @strip:tenant:end
    },

    async listRoles(tenantId) {
      const db = dbProvider();
      // @strip:tenant:start
      const resolvedTenantId = requireTenantId(tenantId);
      const roleRows = await db
        .select()
        .from(roles)
        .where(eq(roles.tenantId, resolvedTenantId))
        .orderBy(desc(roles.isSystem), asc(roles.name));
      // @strip:tenant:fallback
      // void tenantId;
      // const roleRows = await db
      //   .select()
      //   .from(roles)
      //   .orderBy(desc(roles.isSystem), asc(roles.name));
      // @strip:tenant:end

      return attachPermissionsToRoles(db, roleRows);
    },

    async findRoleById(roleId, tenantId) {
      const db = dbProvider();
      // @strip:tenant:start
      const resolvedTenantId = requireTenantId(tenantId);
      const roleRows = await db
        .select()
        .from(roles)
        .where(and(eq(roles.id, roleId), eq(roles.tenantId, resolvedTenantId)));
      // @strip:tenant:fallback
      // void tenantId;
      // const roleRows = await db
      //   .select()
      //   .from(roles)
      //   .where(eq(roles.id, roleId));
      // @strip:tenant:end

      const [withPermissions] = await attachPermissionsToRoles(db, roleRows);
      return withPermissions ?? null;
    },

    async findRoleBySlug(slug, tenantId) {
      const db = dbProvider();
      // @strip:tenant:start
      const resolvedTenantId = requireTenantId(tenantId);
      const roleRows = await db
        .select()
        .from(roles)
        .where(and(eq(roles.slug, slug), eq(roles.tenantId, resolvedTenantId)));
      // @strip:tenant:fallback
      // void tenantId;
      // const roleRows = await db
      //   .select()
      //   .from(roles)
      //   .where(eq(roles.slug, slug));
      // @strip:tenant:end

      const [withPermissions] = await attachPermissionsToRoles(db, roleRows);
      return withPermissions ?? null;
    },

    async findRolesByIds(roleIds, tenantId) {
      if (roleIds.length === 0) {
        return [];
      }

      const db = dbProvider();
      // @strip:tenant:start
      const resolvedTenantId = requireTenantId(tenantId);
      const roleRows = await db
        .select()
        .from(roles)
        .where(
          and(inArray(roles.id, roleIds), eq(roles.tenantId, resolvedTenantId)),
        );
      // @strip:tenant:fallback
      // void tenantId;
      // const roleRows = await db
      //   .select()
      //   .from(roles)
      //   .where(inArray(roles.id, roleIds));
      // @strip:tenant:end

      return attachPermissionsToRoles(db, roleRows);
    },

    async createRole(input) {
      const db = dbProvider();
      const dedupedPermissions = dedupeValidPermissions(input.permissions);
      // @strip:tenant:start
      const resolvedTenantId = requireTenantId(input.tenantId);
      // @strip:tenant:end

      return db.transaction(async (tx) => {
        // @strip:tenant:start
        const [created] = await tx
          .insert(roles)
          .values({
            tenantId: resolvedTenantId,
            name: input.name,
            slug: input.slug,
            description: input.description,
            isSystem: input.isSystem ?? false,
          })
          .returning();
        // @strip:tenant:fallback
        // const [created] = await tx
        //   .insert(roles)
        //   .values({
        //     name: input.name,
        //     slug: input.slug,
        //     description: input.description,
        //     isSystem: input.isSystem ?? false,
        //   })
        //   .returning();
        // @strip:tenant:end

        if (!created) {
          throw new Error("Failed to create role");
        }

        if (dedupedPermissions.length > 0) {
          await tx
            .insert(rolePermissions)
            .values(
              dedupedPermissions.map((permission) => ({
                roleId: created.id,
                permission,
              })),
            )
            .onConflictDoNothing();
        }

        return {
          ...created,
          permissions: dedupedPermissions,
        };
      });
    },

    async ensureSystemRole(input) {
      const db = dbProvider();
      const dedupedPermissions = dedupeValidPermissions(input.permissions);
      // @strip:tenant:start
      const resolvedTenantId = requireTenantId(input.tenantId);
      const existing = await repo.findRoleBySlug(input.slug, resolvedTenantId);
      // @strip:tenant:fallback
      // const existing = await repo.findRoleBySlug(input.slug);
      // @strip:tenant:end
      if (existing) {
        return existing;
      }

      const inserted = await db.transaction(async (tx) => {
        // @strip:tenant:start
        const [created] = await tx
          .insert(roles)
          .values({
            tenantId: resolvedTenantId,
            name: input.name,
            slug: input.slug,
            description: input.description,
            isSystem: true,
          })
          .onConflictDoNothing()
          .returning();
        // @strip:tenant:fallback
        // const [created] = await tx
        //   .insert(roles)
        //   .values({
        //     name: input.name,
        //     slug: input.slug,
        //     description: input.description,
        //     isSystem: true,
        //   })
        //   .onConflictDoNothing()
        //   .returning();
        // @strip:tenant:end

        if (!created) {
          return null;
        }

        if (dedupedPermissions.length > 0) {
          await tx
            .insert(rolePermissions)
            .values(
              dedupedPermissions.map((permission) => ({
                roleId: created.id,
                permission,
              })),
            )
            .onConflictDoNothing();
        }

        return {
          ...created,
          permissions: dedupedPermissions,
        };
      });

      if (inserted) {
        return inserted;
      }

      // @strip:tenant:start
      const concurrent = await repo.findRoleBySlug(
        input.slug,
        resolvedTenantId,
      );
      // @strip:tenant:fallback
      // const concurrent = await repo.findRoleBySlug(input.slug);
      // @strip:tenant:end
      if (!concurrent) {
        throw new Error(`Failed to ensure system role "${input.slug}"`);
      }
      return concurrent;
    },

    async updateRole(roleId, input, tenantId) {
      const db = dbProvider();
      // @strip:tenant:start
      const resolvedTenantId = requireTenantId(tenantId);
      // @strip:tenant:end

      const updatedId = await db.transaction(async (tx) => {
        const updateValues: {
          name?: string;
          slug?: string;
          description?: string | null;
          updatedAt: Date;
        } = {
          updatedAt: new Date(),
        };
        if (input.name !== undefined) {
          updateValues.name = input.name;
        }
        if (input.slug !== undefined) {
          updateValues.slug = input.slug;
        }
        if (input.description !== undefined) {
          updateValues.description = input.description;
        }

        // @strip:tenant:start
        const [updated] = await tx
          .update(roles)
          .set(updateValues)
          .where(
            and(eq(roles.id, roleId), eq(roles.tenantId, resolvedTenantId)),
          )
          .returning({ id: roles.id });
        // @strip:tenant:fallback
        // void tenantId;
        // const [updated] = await tx
        //   .update(roles)
        //   .set(updateValues)
        //   .where(eq(roles.id, roleId))
        //   .returning({ id: roles.id });
        // @strip:tenant:end

        if (!updated) {
          return null;
        }

        if (input.permissions !== undefined) {
          const dedupedPermissions = dedupeValidPermissions(input.permissions);
          await tx
            .delete(rolePermissions)
            .where(eq(rolePermissions.roleId, updated.id));

          if (dedupedPermissions.length > 0) {
            await tx
              .insert(rolePermissions)
              .values(
                dedupedPermissions.map((permission) => ({
                  roleId: updated.id,
                  permission,
                })),
              )
              .onConflictDoNothing();
          }
        }

        return updated.id;
      });

      if (!updatedId) {
        return null;
      }

      // @strip:tenant:start
      return repo.findRoleById(updatedId, resolvedTenantId);
      // @strip:tenant:fallback
      // return repo.findRoleById(updatedId);
      // @strip:tenant:end
    },

    async deleteRole(roleId, tenantId) {
      const db = dbProvider();
      // @strip:tenant:start
      const resolvedTenantId = requireTenantId(tenantId);
      const deleted = await db
        .delete(roles)
        .where(and(eq(roles.id, roleId), eq(roles.tenantId, resolvedTenantId)))
        .returning({ id: roles.id });
      // @strip:tenant:fallback
      // void tenantId;
      // const deleted = await db
      //   .delete(roles)
      //   .where(eq(roles.id, roleId))
      //   .returning({ id: roles.id });
      // @strip:tenant:end

      return deleted.length > 0;
    },

    async replaceUserRoles(userId, roleIds, tenantId) {
      const db = dbProvider();
      const dedupedRoleIds = Array.from(new Set(roleIds));
      // @strip:tenant:start
      const resolvedTenantId = requireTenantId(tenantId);
      // @strip:tenant:end

      await db.transaction(async (tx) => {
        // @strip:tenant:start
        await tx
          .delete(userRoles)
          .where(
            and(
              eq(userRoles.userId, userId),
              eq(userRoles.tenantId, resolvedTenantId),
            ),
          );

        if (dedupedRoleIds.length > 0) {
          await tx
            .insert(userRoles)
            .values(
              dedupedRoleIds.map((roleId) => ({
                userId,
                roleId,
                tenantId: resolvedTenantId,
              })),
            )
            .onConflictDoNothing();
        }
        // @strip:tenant:fallback
        // void tenantId;
        // await tx.delete(userRoles).where(eq(userRoles.userId, userId));
        //
        // if (dedupedRoleIds.length > 0) {
        //   await tx
        //     .insert(userRoles)
        //     .values(
        //       dedupedRoleIds.map((roleId) => ({
        //         userId,
        //         roleId,
        //       })),
        //     )
        //     .onConflictDoNothing();
        // }
        // @strip:tenant:end
      });
    },

    async assignUserRole(userId, roleId, tenantId) {
      const db = dbProvider();
      // @strip:tenant:start
      const resolvedTenantId = requireTenantId(tenantId);
      await db
        .insert(userRoles)
        .values({
          userId,
          roleId,
          tenantId: resolvedTenantId,
        })
        .onConflictDoNothing();
      // @strip:tenant:fallback
      // void tenantId;
      // await db
      //   .insert(userRoles)
      //   .values({
      //     userId,
      //     roleId,
      //   })
      //   .onConflictDoNothing();
      // @strip:tenant:end
    },

    async assignBootstrapGlobalRole(userId, adminRoleId, memberRoleId) {
      // @strip:tenant:start
      void userId;
      void adminRoleId;
      void memberRoleId;
      throw AppError.badRequest(
        "TENANT_REQUIRED",
        "Global bootstrap role assignment is only available when multi-tenancy is disabled",
      );
      // @strip:tenant:fallback
      // const db = dbProvider();
      // return db.transaction(async (tx) => {
      //   await tx.execute(sql`SELECT pg_advisory_xact_lock(948271653)`);
      //   const [existingAdmin] = await tx
      //     .select({ userId: userRoles.userId })
      //     .from(userRoles)
      //     .where(eq(userRoles.roleId, adminRoleId))
      //     .limit(1);
      //
      //   const shouldAssignAdmin =
      //     !existingAdmin || existingAdmin.userId === userId;
      //   const targetRole = shouldAssignAdmin ? "admin" : "member";
      //   const targetRoleId = shouldAssignAdmin ? adminRoleId : memberRoleId;
      //
      //   await tx
      //     .insert(userRoles)
      //     .values({
      //       userId,
      //       roleId: targetRoleId,
      //     })
      //     .onConflictDoNothing();
      //
      //   return targetRole;
      // });
      // @strip:tenant:end
    },

    async userExists(userId) {
      const db = dbProvider();
      const [row] = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.id, userId));
      return Boolean(row);
    },

    async countUsers() {
      const db = dbProvider();
      const [row] = await db.select({ total: count() }).from(users);
      return Number(row?.total ?? 0);
    },

    // @strip:tenant:start
    async listTenantMemberAssignments(tenantId) {
      const db = dbProvider();
      const memberRows = await db
        .select({
          userId: users.id,
          name: users.name,
          email: users.email,
          image: users.image,
          membershipRole: tenantMembers.role,
        })
        .from(tenantMembers)
        .innerJoin(users, eq(tenantMembers.userId, users.id))
        .where(eq(tenantMembers.tenantId, tenantId))
        .orderBy(asc(tenantMembers.createdAt), asc(users.name));

      if (memberRows.length === 0) {
        return [];
      }

      const memberUserIds = memberRows.map((row) => row.userId);
      const assignedRows = await db
        .select({
          userId: userRoles.userId,
          roleId: roles.id,
          roleName: roles.name,
          roleSlug: roles.slug,
          roleIsSystem: roles.isSystem,
        })
        .from(userRoles)
        .innerJoin(roles, eq(userRoles.roleId, roles.id))
        .where(
          and(
            eq(userRoles.tenantId, tenantId),
            eq(roles.tenantId, tenantId),
            inArray(userRoles.userId, memberUserIds),
          ),
        )
        .orderBy(desc(roles.isSystem), asc(roles.name));

      const rolesByUser = new Map<string, RoleSummary[]>();
      for (const row of assignedRows) {
        const list = rolesByUser.get(row.userId) ?? [];
        list.push({
          id: row.roleId,
          name: row.roleName,
          slug: row.roleSlug,
          isSystem: row.roleIsSystem,
        });
        rolesByUser.set(row.userId, list);
      }

      return memberRows.map((row) => ({
        user: {
          id: row.userId,
          name: row.name,
          email: row.email,
          image: row.image ?? null,
        },
        membershipRole: row.membershipRole,
        roles: rolesByUser.get(row.userId) ?? [],
      }));
    },

    async findTenantMembership(userId, tenantId) {
      const db = dbProvider();
      const [row] = await db
        .select({
          id: tenantMembers.id,
          tenantId: tenantMembers.tenantId,
          userId: tenantMembers.userId,
          role: tenantMembers.role,
        })
        .from(tenantMembers)
        .where(
          and(
            eq(tenantMembers.userId, userId),
            eq(tenantMembers.tenantId, tenantId),
          ),
        );
      return row ?? null;
    },

    async listUserMemberships(userId) {
      const db = dbProvider();
      return db
        .select({
          id: tenantMembers.id,
          tenantId: tenantMembers.tenantId,
          userId: tenantMembers.userId,
          role: tenantMembers.role,
        })
        .from(tenantMembers)
        .where(eq(tenantMembers.userId, userId))
        .orderBy(asc(tenantMembers.createdAt), asc(tenantMembers.id));
    },
    // @strip:tenant:fallback
    // async listGlobalUserAssignments() {
    //   const db = dbProvider();
    //   const userRows = await db
    //     .select({
    //       id: users.id,
    //       name: users.name,
    //       email: users.email,
    //       image: users.image,
    //     })
    //     .from(users)
    //     .orderBy(asc(users.createdAt), asc(users.name));
    //
    //   if (userRows.length === 0) {
    //     return [];
    //   }
    //
    //   const userIds = userRows.map((row) => row.id);
    //   const assignedRows = await db
    //     .select({
    //       userId: userRoles.userId,
    //       roleId: roles.id,
    //       roleName: roles.name,
    //       roleSlug: roles.slug,
    //       roleIsSystem: roles.isSystem,
    //     })
    //     .from(userRoles)
    //     .innerJoin(roles, eq(userRoles.roleId, roles.id))
    //     .where(inArray(userRoles.userId, userIds))
    //     .orderBy(desc(roles.isSystem), asc(roles.name));
    //
    //   const rolesByUser = new Map<string, RoleSummary[]>();
    //   for (const row of assignedRows) {
    //     const list = rolesByUser.get(row.userId) ?? [];
    //     list.push({
    //       id: row.roleId,
    //       name: row.roleName,
    //       slug: row.roleSlug,
    //       isSystem: row.roleIsSystem,
    //     });
    //     rolesByUser.set(row.userId, list);
    //   }
    //
    //   return userRows.map((row) => ({
    //     user: {
    //       id: row.id,
    //       name: row.name,
    //       email: row.email,
    //       image: row.image ?? null,
    //     },
    //     roles: rolesByUser.get(row.id) ?? [],
    //   }));
    // },
    // @strip:tenant:end
  };

  return repo;
}

export const rbacRepository = createRbacRepository();
