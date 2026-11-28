import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import {
  getDb,
  tenantInvitations,
  tenantMembers,
  tenants,
  users,
  type Database,
} from "@/db";
// @strip:rbac:start
import { roles, userRoles } from "@/db/schema/rbac.schema";
// @strip:rbac:end
import type { TenantMemberRole } from "@/db/schema/tenant.schema";
import type { MembershipContext, TenantContext } from "@/server/types";

export interface TenantRecord {
  id: string;
  name: string;
  slug: string;
  createdByUserId: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface TenantMembershipRecord {
  id: string;
  tenantId: string;
  userId: string;
  role: TenantMemberRole;
  createdAt: Date;
}

export interface UserTenantWithMembership {
  tenant: TenantRecord;
  membership: TenantMembershipRecord;
}

export interface TenantMemberDetail extends TenantMembershipRecord {
  user: {
    id: string;
    name: string;
    email: string;
    image: string | null;
  };
}

export interface TenantInvitationRecord {
  id: string;
  tenantId: string;
  email: string;
  token: string;
  invitedByUserId: string;
  // @strip:rbac:start
  rbacRoleId: string | null;
  // @strip:rbac:fallback
  // memberRole: "admin" | "member";
  // @strip:rbac:end
  expiresAt: Date;
  acceptedAt: Date | null;
  createdAt: Date;
}

// @strip:rbac:start
export interface TenantInvitationDetail extends TenantInvitationRecord {
  rbacRole: {
    id: string;
    name: string;
    slug: string;
  } | null;
}
// @strip:rbac:fallback
// export type TenantInvitationDetail = TenantInvitationRecord;
// @strip:rbac:end

export interface TenantInvitationWithTenant {
  invitation: TenantInvitationRecord;
  tenant: TenantRecord;
}

export interface CreateTenantWithOwnerInput {
  name: string;
  slug: string;
  createdByUserId: string;
}

export interface CreateInvitationRepoInput {
  tenantId: string;
  email: string;
  token: string;
  invitedByUserId: string;
  // @strip:rbac:start
  rbacRoleId?: string | null;
  // @strip:rbac:fallback
  // memberRole?: "admin" | "member";
  // @strip:rbac:end
  expiresAt: Date;
}

export interface AcceptInvitationRepoInput {
  invitationId: string;
  tenantId: string;
  userId: string;
  role: TenantMemberRole;
  acceptedAt: Date;
}

export interface AcceptInvitationRepoResult {
  accepted: boolean;
  membership: TenantMembershipRecord | null;
  insertedNewMember: boolean;
}

export interface TenantRepository {
  findTenantById(tenantId: string): Promise<TenantRecord | null>;
  findTenantBySlug(slug: string): Promise<TenantRecord | null>;
  findMembership(
    userId: string,
    tenantId: string,
  ): Promise<TenantMembershipRecord | null>;
  findTenantAndMembership(
    userId: string,
    tenantId: string,
  ): Promise<{
    tenant: TenantContext;
    membership: MembershipContext;
  } | null>;
  listUserTenants(userId: string): Promise<UserTenantWithMembership[]>;
  createTenantWithOwner(
    input: CreateTenantWithOwnerInput,
  ): Promise<UserTenantWithMembership>;
  updateTenant(
    tenantId: string,
    input: { name: string },
  ): Promise<TenantRecord | null>;
  deleteTenant(tenantId: string): Promise<boolean>;
  listMembers(tenantId: string): Promise<TenantMemberDetail[]>;
  isMemberByEmail(tenantId: string, email: string): Promise<boolean>;
  removeMember(tenantId: string, userId: string): Promise<boolean>;
  // @strip:rbac:start
  // @strip:rbac:fallback
  // updateMemberRole(
  //   tenantId: string,
  //   userId: string,
  //   role: "admin" | "member",
  // ): Promise<TenantMemberDetail | null>;
  // @strip:rbac:end
  listInvitations(tenantId: string): Promise<TenantInvitationDetail[]>;
  createInvitation(
    input: CreateInvitationRepoInput,
  ): Promise<TenantInvitationDetail>;
  findInvitationById(
    invitationId: string,
    tenantId: string,
  ): Promise<TenantInvitationRecord | null>;
  deleteInvitation(invitationId: string, tenantId: string): Promise<boolean>;
  findInvitationByToken(
    token: string,
  ): Promise<TenantInvitationWithTenant | null>;
  acceptInvitation(
    input: AcceptInvitationRepoInput,
  ): Promise<AcceptInvitationRepoResult>;
}

/**
 * Creates a Drizzle-backed repository for workspaces, memberships, and invitations.
 */
export function createTenantRepository(
  dbProvider: () => Database = getDb,
): TenantRepository {
  const repo: TenantRepository = {
    async findTenantById(tenantId) {
      const db = dbProvider();
      const [row] = await db
        .select()
        .from(tenants)
        .where(eq(tenants.id, tenantId));
      return row ?? null;
    },

    async findTenantBySlug(slug) {
      const db = dbProvider();
      const [row] = await db
        .select()
        .from(tenants)
        .where(eq(tenants.slug, slug));
      return row ?? null;
    },

    async findMembership(userId, tenantId) {
      const db = dbProvider();
      const [row] = await db
        .select()
        .from(tenantMembers)
        .where(
          and(
            eq(tenantMembers.userId, userId),
            eq(tenantMembers.tenantId, tenantId),
          ),
        );
      return row ?? null;
    },

    async findTenantAndMembership(userId, tenantId) {
      const db = dbProvider();
      const [row] = await db
        .select({
          tenant: {
            id: tenants.id,
            name: tenants.name,
            slug: tenants.slug,
            createdByUserId: tenants.createdByUserId,
          },
          membership: {
            id: tenantMembers.id,
            tenantId: tenantMembers.tenantId,
            userId: tenantMembers.userId,
            role: tenantMembers.role,
          },
        })
        .from(tenantMembers)
        .innerJoin(tenants, eq(tenantMembers.tenantId, tenants.id))
        .where(
          and(
            eq(tenantMembers.userId, userId),
            eq(tenantMembers.tenantId, tenantId),
          ),
        );
      return row ?? null;
    },

    async listUserTenants(userId) {
      const db = dbProvider();
      return db
        .select({
          tenant: tenants,
          membership: tenantMembers,
        })
        .from(tenantMembers)
        .innerJoin(tenants, eq(tenantMembers.tenantId, tenants.id))
        .where(eq(tenantMembers.userId, userId))
        .orderBy(asc(tenantMembers.createdAt), asc(tenantMembers.id));
    },

    async createTenantWithOwner(input) {
      const db = dbProvider();
      return db.transaction(async (tx) => {
        const [tenant] = await tx
          .insert(tenants)
          .values({
            name: input.name,
            slug: input.slug,
            createdByUserId: input.createdByUserId,
          })
          .returning();

        if (!tenant) {
          throw new Error("Failed to create workspace");
        }

        const [membership] = await tx
          .insert(tenantMembers)
          .values({
            tenantId: tenant.id,
            userId: input.createdByUserId,
            role: "owner",
          })
          .returning();

        if (!membership) {
          throw new Error("Failed to create owner membership");
        }

        return { tenant, membership };
      });
    },

    async updateTenant(tenantId, input) {
      const db = dbProvider();
      const [updated] = await db
        .update(tenants)
        .set({
          name: input.name,
          updatedAt: new Date(),
        })
        .where(eq(tenants.id, tenantId))
        .returning();
      return updated ?? null;
    },

    async deleteTenant(tenantId) {
      const db = dbProvider();
      const deleted = await db
        .delete(tenants)
        .where(eq(tenants.id, tenantId))
        .returning({ id: tenants.id });
      return deleted.length > 0;
    },

    async listMembers(tenantId) {
      const db = dbProvider();
      const rows = await db
        .select({
          id: tenantMembers.id,
          tenantId: tenantMembers.tenantId,
          userId: tenantMembers.userId,
          role: tenantMembers.role,
          createdAt: tenantMembers.createdAt,
          user: {
            id: users.id,
            name: users.name,
            email: users.email,
            image: users.image,
          },
        })
        .from(tenantMembers)
        .innerJoin(users, eq(tenantMembers.userId, users.id))
        .where(eq(tenantMembers.tenantId, tenantId))
        .orderBy(asc(tenantMembers.createdAt), asc(users.name));

      return rows.map((row) => ({
        ...row,
        user: {
          ...row.user,
          image: row.user.image ?? null,
        },
      }));
    },

    async isMemberByEmail(tenantId, email) {
      const db = dbProvider();
      const normalizedEmail = email.trim().toLowerCase();
      const [row] = await db
        .select({ id: tenantMembers.id })
        .from(tenantMembers)
        .innerJoin(users, eq(tenantMembers.userId, users.id))
        .where(
          and(
            eq(tenantMembers.tenantId, tenantId),
            eq(sql`lower(${users.email})`, normalizedEmail),
          ),
        );
      return Boolean(row);
    },

    async removeMember(tenantId, userId) {
      const db = dbProvider();
      return db.transaction(async (tx) => {
        // @strip:rbac:start
        await tx
          .delete(userRoles)
          .where(
            and(eq(userRoles.tenantId, tenantId), eq(userRoles.userId, userId)),
          );
        // @strip:rbac:end

        const deleted = await tx
          .delete(tenantMembers)
          .where(
            and(
              eq(tenantMembers.tenantId, tenantId),
              eq(tenantMembers.userId, userId),
            ),
          )
          .returning({ id: tenantMembers.id });

        return deleted.length > 0;
      });
    },

    // @strip:rbac:start
    // @strip:rbac:fallback
    // async updateMemberRole(tenantId, userId, role) {
    //   const db = dbProvider();
    //   const [updated] = await db
    //     .update(tenantMembers)
    //     .set({ role })
    //     .where(
    //       and(
    //         eq(tenantMembers.tenantId, tenantId),
    //         eq(tenantMembers.userId, userId),
    //       ),
    //     )
    //     .returning();
    //
    //   if (!updated) {
    //     return null;
    //   }
    //
    //   const [userRow] = await db
    //     .select({
    //       id: users.id,
    //       name: users.name,
    //       email: users.email,
    //       image: users.image,
    //     })
    //     .from(users)
    //     .where(eq(users.id, userId));
    //
    //   return {
    //     ...updated,
    //     user: userRow
    //       ? { ...userRow, image: userRow.image ?? null }
    //       : {
    //           id: userId,
    //           name: "Unknown",
    //           email: "",
    //           image: null,
    //         },
    //   };
    // },
    // @strip:rbac:end

    async listInvitations(tenantId) {
      const db = dbProvider();
      // @strip:rbac:start
      const rows = await db
        .select({
          invitation: tenantInvitations,
          roleId: roles.id,
          roleName: roles.name,
          roleSlug: roles.slug,
        })
        .from(tenantInvitations)
        .leftJoin(roles, eq(tenantInvitations.rbacRoleId, roles.id))
        .where(
          and(
            eq(tenantInvitations.tenantId, tenantId),
            isNull(tenantInvitations.acceptedAt),
          ),
        )
        .orderBy(desc(tenantInvitations.createdAt));

      return rows.map((row) => ({
        ...row.invitation,
        rbacRole:
          row.roleId && row.roleName && row.roleSlug
            ? { id: row.roleId, name: row.roleName, slug: row.roleSlug }
            : null,
      }));
      // @strip:rbac:fallback
      // return db
      //   .select()
      //   .from(tenantInvitations)
      //   .where(
      //     and(
      //       eq(tenantInvitations.tenantId, tenantId),
      //       isNull(tenantInvitations.acceptedAt),
      //     ),
      //   )
      //   .orderBy(desc(tenantInvitations.createdAt));
      // @strip:rbac:end
    },

    async createInvitation(input) {
      const db = dbProvider();
      // @strip:rbac:start
      const [created] = await db
        .insert(tenantInvitations)
        .values({
          tenantId: input.tenantId,
          email: input.email,
          token: input.token,
          invitedByUserId: input.invitedByUserId,
          rbacRoleId: input.rbacRoleId ?? null,
          expiresAt: input.expiresAt,
        })
        .returning();

      if (!created) {
        throw new Error("Failed to create invitation");
      }

      let rbacRole: TenantInvitationDetail["rbacRole"] = null;
      if (created.rbacRoleId) {
        const [role] = await db
          .select({
            id: roles.id,
            name: roles.name,
            slug: roles.slug,
          })
          .from(roles)
          .where(eq(roles.id, created.rbacRoleId));
        if (role) {
          rbacRole = role;
        }
      }

      return {
        ...created,
        rbacRole,
      };
      // @strip:rbac:fallback
      // const [created] = await db
      //   .insert(tenantInvitations)
      //   .values({
      //     tenantId: input.tenantId,
      //     email: input.email,
      //     token: input.token,
      //     invitedByUserId: input.invitedByUserId,
      //     memberRole: input.memberRole ?? "member",
      //     expiresAt: input.expiresAt,
      //   })
      //   .returning();
      //
      // if (!created) {
      //   throw new Error("Failed to create invitation");
      // }
      //
      // return created;
      // @strip:rbac:end
    },

    async findInvitationById(invitationId, tenantId) {
      const db = dbProvider();
      const [row] = await db
        .select()
        .from(tenantInvitations)
        .where(
          and(
            eq(tenantInvitations.id, invitationId),
            eq(tenantInvitations.tenantId, tenantId),
          ),
        );
      return row ?? null;
    },

    async deleteInvitation(invitationId, tenantId) {
      const db = dbProvider();
      const deleted = await db
        .delete(tenantInvitations)
        .where(
          and(
            eq(tenantInvitations.id, invitationId),
            eq(tenantInvitations.tenantId, tenantId),
          ),
        )
        .returning({ id: tenantInvitations.id });
      return deleted.length > 0;
    },

    async findInvitationByToken(token) {
      const db = dbProvider();
      const [row] = await db
        .select({
          invitation: tenantInvitations,
          tenant: tenants,
        })
        .from(tenantInvitations)
        .innerJoin(tenants, eq(tenantInvitations.tenantId, tenants.id))
        .where(eq(tenantInvitations.token, token));
      return row ?? null;
    },

    async acceptInvitation(input) {
      const db = dbProvider();
      return db.transaction(async (tx) => {
        const [updatedInvitation] = await tx
          .update(tenantInvitations)
          .set({ acceptedAt: input.acceptedAt })
          .where(
            and(
              eq(tenantInvitations.id, input.invitationId),
              isNull(tenantInvitations.acceptedAt),
            ),
          )
          .returning({ id: tenantInvitations.id });

        if (!updatedInvitation) {
          return {
            accepted: false,
            membership: null,
            insertedNewMember: false,
          };
        }

        const [insertedMembership] = await tx
          .insert(tenantMembers)
          .values({
            tenantId: input.tenantId,
            userId: input.userId,
            role: input.role,
          })
          .onConflictDoNothing()
          .returning();

        if (insertedMembership) {
          return {
            accepted: true,
            membership: insertedMembership,
            insertedNewMember: true,
          };
        }

        const [existingMembership] = await tx
          .select()
          .from(tenantMembers)
          .where(
            and(
              eq(tenantMembers.tenantId, input.tenantId),
              eq(tenantMembers.userId, input.userId),
            ),
          );

        return {
          accepted: true,
          membership: existingMembership ?? null,
          insertedNewMember: false,
        };
      });
    },
  };

  return repo;
}

export const tenantRepository = createTenantRepository();
