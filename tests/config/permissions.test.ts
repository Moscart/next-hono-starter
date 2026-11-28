import { describe, expect, it } from "vitest";
import {
  ALL_PERMISSIONS,
  isValidPermission,
  PERMISSION_GROUPS,
  PERMISSIONS,
} from "@/shared/permissions";
import {
  assignUserRolesSchema,
  createRoleSchema,
  updateRoleSchema,
} from "@/shared/schemas/rbac.schema";

describe("permissions catalog", () => {
  it("defines active permissions cleanly across modes", () => {
    // @strip:tenant:start
    expect(ALL_PERMISSIONS).toHaveLength(9);
    expect(ALL_PERMISSIONS).toEqual(
      expect.arrayContaining([
        "role:read",
        "role:manage",
        "user:read",
        "user_role:assign",
        "tenant:update",
        "tenant:delete",
        "member:read",
        "member:invite",
        "member:remove",
      ]),
    );
    // @strip:tenant:fallback
    // expect(ALL_PERMISSIONS).toHaveLength(4);
    // expect(ALL_PERMISSIONS).toEqual(
    //   expect.arrayContaining([
    //     "role:read",
    //     "role:manage",
    //     "user:read",
    //     "user_role:assign",
    //   ]),
    // );
    // @strip:tenant:end
    expect(Object.keys(PERMISSIONS)).toEqual(ALL_PERMISSIONS);
  });

  it("validates permission strings with isValidPermission", () => {
    expect(isValidPermission("role:read")).toBe(true);
    expect(isValidPermission("role:manage")).toBe(true);
    expect(isValidPermission("settings:manage")).toBe(false);
    expect(isValidPermission("")).toBe(false);
  });

  it("groups permissions with UI metadata", () => {
    const groupedKeys = PERMISSION_GROUPS.flatMap((group) =>
      group.permissions.map((perm) => perm.key),
    );
    expect(groupedKeys).toEqual(ALL_PERMISSIONS);
  });
});

describe("RBAC schemas", () => {
  it("validates createRoleSchema, updateRoleSchema, and assignUserRolesSchema", () => {
    expect(
      createRoleSchema.safeParse({
        name: "Editor",
        description: "Can view roles",
        permissions: ["role:read"],
      }).success,
    ).toBe(true);

    expect(
      createRoleSchema.safeParse({
        name: "Invalid",
        permissions: ["settings:manage"],
      }).success,
    ).toBe(false);

    expect(
      updateRoleSchema.safeParse({
        name: "Updated Role",
        permissions: ["role:manage"],
      }).success,
    ).toBe(true);

    expect(
      assignUserRolesSchema.safeParse({
        roleIds: ["role-1", "role-2"],
      }).success,
    ).toBe(true);
  });
});
