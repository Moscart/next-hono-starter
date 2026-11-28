import { relations } from "drizzle-orm";
import {
  boolean,
  index,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { users } from "./auth.schema";
// @strip:tenant:start
import { tenants } from "./tenant.schema";
// @strip:tenant:end

export const roles = pgTable(
  "roles",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    // @strip:tenant:start
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    // @strip:tenant:end
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    description: text("description"),
    isSystem: boolean("is_system").default(false).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    // @strip:tenant:start
    uniqueIndex("roles_tenant_slug_uidx").on(table.tenantId, table.slug),
    index("roles_tenant_id_idx").on(table.tenantId),
    // @strip:tenant:fallback
    // uniqueIndex("roles_slug_uidx").on(table.slug),
    // @strip:tenant:end
  ],
);

export const rolePermissions = pgTable(
  "role_permissions",
  {
    roleId: text("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "cascade" }),
    permission: text("permission").notNull(),
  },
  (table) => [primaryKey({ columns: [table.roleId, table.permission] })],
);

export const userRoles = pgTable(
  "user_roles",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    roleId: text("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "cascade" }),
    // @strip:tenant:start
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    // @strip:tenant:end
    assignedAt: timestamp("assigned_at").defaultNow().notNull(),
  },
  (table) => [
    // @strip:tenant:start
    primaryKey({
      columns: [table.userId, table.roleId, table.tenantId],
    }),
    index("user_roles_tenant_user_idx").on(table.tenantId, table.userId),
    // @strip:tenant:fallback
    // primaryKey({
    //   columns: [table.userId, table.roleId],
    // }),
    // @strip:tenant:end
    index("user_roles_user_id_idx").on(table.userId),
    index("user_roles_role_id_idx").on(table.roleId),
  ],
);

// @strip:tenant:start
export const rolesRelations = relations(roles, ({ one, many }) => ({
  tenant: one(tenants, {
    fields: [roles.tenantId],
    references: [tenants.id],
  }),
  permissions: many(rolePermissions),
  userRoles: many(userRoles),
}));
// @strip:tenant:fallback
// export const rolesRelations = relations(roles, ({ many }) => ({
//   permissions: many(rolePermissions),
//   userRoles: many(userRoles),
// }));
// @strip:tenant:end

export const rolePermissionsRelations = relations(
  rolePermissions,
  ({ one }) => ({
    role: one(roles, {
      fields: [rolePermissions.roleId],
      references: [roles.id],
    }),
  }),
);

export const userRolesRelations = relations(userRoles, ({ one }) => ({
  user: one(users, {
    fields: [userRoles.userId],
    references: [users.id],
  }),
  role: one(roles, {
    fields: [userRoles.roleId],
    references: [roles.id],
  }),
  // @strip:tenant:start
  tenant: one(tenants, {
    fields: [userRoles.tenantId],
    references: [tenants.id],
  }),
  // @strip:tenant:end
}));
