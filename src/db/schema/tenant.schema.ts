import { relations } from "drizzle-orm";
import {
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { users } from "./auth.schema";
// @strip:rbac:start
import { roles } from "./rbac.schema";
// @strip:rbac:end

// @strip:rbac:start
export type TenantMemberRole = "owner" | "member";
// @strip:rbac:fallback
// export type TenantMemberRole = "owner" | "admin" | "member";
// @strip:rbac:end

export const tenants = pgTable(
  "tenants",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    name: text("name").notNull(),
    slug: text("slug").notNull().unique(),
    createdByUserId: text("created_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("tenants_created_by_user_id_idx").on(table.createdByUserId),
  ],
);

export const tenantMembers = pgTable(
  "tenant_members",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: text("role").$type<TenantMemberRole>().notNull().default("member"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("tenant_members_tenant_user_uidx").on(
      table.tenantId,
      table.userId,
    ),
    index("tenant_members_user_id_idx").on(table.userId),
  ],
);

export const tenantInvitations = pgTable(
  "tenant_invitations",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    token: text("token").notNull().unique(),
    invitedByUserId: text("invited_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // @strip:rbac:start
    rbacRoleId: text("rbac_role_id").references(() => roles.id, {
      onDelete: "set null",
    }),
    // @strip:rbac:fallback
    // memberRole: text("member_role").$type<"admin" | "member">().notNull().default("member"),
    // @strip:rbac:end
    expiresAt: timestamp("expires_at").notNull(),
    acceptedAt: timestamp("accepted_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("tenant_invitations_tenant_id_idx").on(table.tenantId),
    index("tenant_invitations_email_idx").on(table.email),
  ],
);

export const tenantsRelations = relations(tenants, ({ one, many }) => ({
  createdBy: one(users, {
    fields: [tenants.createdByUserId],
    references: [users.id],
  }),
  members: many(tenantMembers),
  invitations: many(tenantInvitations),
}));

export const tenantMembersRelations = relations(tenantMembers, ({ one }) => ({
  tenant: one(tenants, {
    fields: [tenantMembers.tenantId],
    references: [tenants.id],
  }),
  user: one(users, {
    fields: [tenantMembers.userId],
    references: [users.id],
  }),
}));

export const tenantInvitationsRelations = relations(
  tenantInvitations,
  ({ one }) => ({
    tenant: one(tenants, {
      fields: [tenantInvitations.tenantId],
      references: [tenants.id],
    }),
    invitedBy: one(users, {
      fields: [tenantInvitations.invitedByUserId],
      references: [users.id],
    }),
    // @strip:rbac:start
    rbacRole: one(roles, {
      fields: [tenantInvitations.rbacRoleId],
      references: [roles.id],
    }),
    // @strip:rbac:end
  }),
);
