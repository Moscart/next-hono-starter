import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { ME_QUERY_KEY } from "@/features/auth/hooks";
import { canAccess } from "@/features/rbac/can-access";
import { buildUpdateRolePayload } from "@/features/rbac/components/RoleFormDialog";
import {
  buildAssignUserRolesMutationOptions,
  buildCreateRoleMutationOptions,
  buildDeleteRoleMutationOptions,
  buildUpdateRoleMutationOptions,
  RBAC_ASSIGNMENTS_QUERY_KEY,
  RBAC_ROLES_QUERY_KEY,
} from "@/features/rbac/hooks";
import { apiClient } from "@/lib/api-client";

function createDeferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

describe("canAccess", () => {
  it("returns true when rbacEnabled is false regardless of held permissions", () => {
    expect(
      canAccess({
        rbacEnabled: false,
        permissions: [],
        required: "role:manage",
      }),
    ).toBe(true);

    expect(
      canAccess({
        rbacEnabled: false,
        permissions: [],
        required: "user_role:assign",
        isOwner: false,
      }),
    ).toBe(true);
  });

  it("returns true when isOwner is true even without explicit permissions", () => {
    expect(
      canAccess({
        rbacEnabled: true,
        permissions: [],
        required: "role:manage",
        isOwner: true,
      }),
    ).toBe(true);
  });

  it("returns true when rbacEnabled is true and required permission is held", () => {
    expect(
      canAccess({
        rbacEnabled: true,
        permissions: ["role:read", "role:manage"],
        required: "role:manage",
        isOwner: false,
      }),
    ).toBe(true);
  });

  it("returns false when rbacEnabled is true, not owner, and required permission is missing", () => {
    expect(
      canAccess({
        rbacEnabled: true,
        permissions: ["role:read", "user:read"],
        required: "role:manage",
      }),
    ).toBe(false);

    expect(
      canAccess({
        rbacEnabled: true,
        permissions: [],
        required: "user_role:assign",
        isOwner: false,
      }),
    ).toBe(false);
  });

  // @strip:tenant:start
  it("checks tenant-scoped permissions accurately when tenant module is active", () => {
    expect(
      canAccess({
        rbacEnabled: true,
        permissions: ["member:read"],
        required: "member:invite",
      }),
    ).toBe(false);

    expect(
      canAccess({
        rbacEnabled: true,
        permissions: ["member:read", "member:invite"],
        required: "member:invite",
      }),
    ).toBe(true);

    expect(
      canAccess({
        rbacEnabled: true,
        permissions: [],
        required: "tenant:delete",
        isOwner: true,
      }),
    ).toBe(true);
  });
  // @strip:tenant:end
});

describe("RBAC RPC paths and hooks", () => {
  it("exposes relative RBAC RPC endpoints", () => {
    expect(apiClient.api.rbac.roles.$path()).toBe("/api/rbac/roles");
    expect(
      apiClient.api.rbac.roles[":roleId"].$path({
        param: { roleId: "role-1" },
      }),
    ).toBe("/api/rbac/roles/role-1");
    expect(apiClient.api.rbac.assignments.$path()).toBe(
      "/api/rbac/assignments",
    );
    expect(
      apiClient.api.rbac.assignments[":userId"].$path({
        param: { userId: "user-1" },
      }),
    ).toBe("/api/rbac/assignments/user-1");
  });

  it("builds deterministic RBAC query keys", () => {
    // @strip:tenant:start
    expect(RBAC_ROLES_QUERY_KEY("t-1")).toEqual(["rbac", "roles", "t-1"]);
    expect(RBAC_ROLES_QUERY_KEY()).toEqual(["rbac", "roles", "current"]);
    expect(RBAC_ASSIGNMENTS_QUERY_KEY("t-1")).toEqual([
      "rbac",
      "assignments",
      "t-1",
    ]);
    expect(RBAC_ASSIGNMENTS_QUERY_KEY()).toEqual([
      "rbac",
      "assignments",
      "current",
    ]);
    // @strip:tenant:fallback
    // expect(RBAC_ROLES_QUERY_KEY()).toEqual(["rbac", "roles"]);
    // expect(RBAC_ASSIGNMENTS_QUERY_KEY()).toEqual(["rbac", "assignments"]);
    // @strip:tenant:end
  });

  it("returns awaited invalidation promises from all RBAC mutation onSuccess handlers", async () => {
    const queryClient = new QueryClient();
    const cases: Array<{
      name: string;
      build: () => { onSuccess: () => Promise<unknown> };
      expectedKeys: readonly (readonly unknown[])[];
    }> = [
      {
        name: "createRole",
        build: () => buildCreateRoleMutationOptions(queryClient),
        expectedKeys: [
          ["rbac"],
          ME_QUERY_KEY,
          // @strip:tenant:start
          ["tenant", "current", "rbac-roles"],
          // @strip:tenant:end
        ],
      },
      {
        name: "updateRole",
        build: () => buildUpdateRoleMutationOptions(queryClient),
        expectedKeys: [
          ["rbac"],
          ME_QUERY_KEY,
          // @strip:tenant:start
          ["tenant", "current", "rbac-roles"],
          // @strip:tenant:end
        ],
      },
      {
        name: "deleteRole",
        build: () => buildDeleteRoleMutationOptions(queryClient),
        expectedKeys: [
          ["rbac"],
          ME_QUERY_KEY,
          // @strip:tenant:start
          ["tenant", "current", "rbac-roles"],
          // @strip:tenant:end
        ],
      },
      {
        name: "assignUserRoles",
        build: () => buildAssignUserRolesMutationOptions(queryClient),
        expectedKeys: [["rbac"], ME_QUERY_KEY],
      },
    ];

    for (const testCase of cases) {
      const deferreds: Array<ReturnType<typeof createDeferred>> = [];
      const invalidateSpy = vi
        .spyOn(queryClient, "invalidateQueries")
        .mockImplementation(() => {
          const deferred = createDeferred();
          deferreds.push(deferred);
          return deferred.promise;
        });

      const options = testCase.build();
      let settled = false;
      const pending = options.onSuccess().then(() => {
        settled = true;
      });

      await Promise.resolve();
      expect(deferreds.length).toBeGreaterThanOrEqual(
        testCase.expectedKeys.length,
      );
      expect(settled).toBe(false);

      for (let i = 0; i < deferreds.length - 1; i++) {
        deferreds[i]!.resolve();
      }
      await Promise.resolve();
      if (deferreds.length > 1) {
        expect(settled).toBe(false);
      }

      deferreds[deferreds.length - 1]!.resolve();
      await pending;
      expect(settled).toBe(true);

      const calledKeys = invalidateSpy.mock.calls.map(
        (call) => call[0]?.queryKey,
      );
      expect(calledKeys).toEqual(
        expect.arrayContaining([...testCase.expectedKeys]),
      );

      invalidateSpy.mockRestore();
    }
  });

  it("buildUpdateRolePayload omits permissions when unchanged regardless of order and includes them when changed", () => {
    const role = {
      permissions: ["role:read", "user:read"] as const,
    };

    const unchangedSameOrder = buildUpdateRolePayload(role, {
      name: "Auditor",
      description: "  Reads roles and users  ",
      permissions: ["role:read", "user:read"],
    });
    expect(unchangedSameOrder).toEqual({
      name: "Auditor",
      description: "Reads roles and users",
    });
    expect("permissions" in unchangedSameOrder).toBe(false);

    const unchangedDifferentOrder = buildUpdateRolePayload(role, {
      name: "Auditor",
      description: "   ",
      permissions: ["user:read", "role:read"],
    });
    expect(unchangedDifferentOrder).toEqual({
      name: "Auditor",
      description: null,
    });
    expect("permissions" in unchangedDifferentOrder).toBe(false);

    const changedPermissions = buildUpdateRolePayload(role, {
      name: "Auditor",
      description: "",
      permissions: ["role:read", "role:manage"],
    });
    expect(changedPermissions).toEqual({
      name: "Auditor",
      description: null,
      permissions: ["role:read", "role:manage"],
    });
  });
});
