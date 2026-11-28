import { describe, expect, it } from "vitest";
import { ME_QUERY_KEY } from "@/features/auth/hooks";
import { apiClient } from "@/lib/api-client";
// @strip:tenant:start
import { QueryClient } from "@tanstack/react-query";
import { vi } from "vitest";
import { buildInviteUrl } from "@/features/tenant/components/InviteMemberDialog";
import {
  buildAcceptInvitationMutationOptions,
  buildCreateInvitationMutationOptions,
  buildCreateTenantMutationOptions,
  buildDeleteTenantMutationOptions,
  buildRemoveMemberMutationOptions,
  buildRevokeInvitationMutationOptions,
  buildSwitchTenantMutationOptions,
  buildUpdateTenantMutationOptions,
  INVITATION_PREVIEW_QUERY_KEY,
  TENANT_INVITATIONS_QUERY_KEY,
  TENANT_MEMBERS_QUERY_KEY,
  TENANTS_QUERY_KEY,
} from "@/features/tenant/hooks";

function createDeferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}
// @strip:tenant:end

describe("dashboard core query & RPC integration", () => {
  it("exposes /api/me RPC path and ME_QUERY_KEY", () => {
    expect(apiClient.api.me.$path()).toBe("/api/me");
    expect(ME_QUERY_KEY).toEqual(["me"]);
  });
});

// @strip:tenant:start
describe("tenant UI hooks and helpers", () => {
  it("builds deterministic tenant query keys", () => {
    expect(TENANTS_QUERY_KEY).toEqual(["tenants"]);
    expect(TENANT_MEMBERS_QUERY_KEY("t-1")).toEqual([
      "tenant",
      "t-1",
      "members",
    ]);
    expect(TENANT_MEMBERS_QUERY_KEY()).toEqual([
      "tenant",
      "current",
      "members",
    ]);
    expect(TENANT_INVITATIONS_QUERY_KEY("t-1")).toEqual([
      "tenant",
      "t-1",
      "invitations",
    ]);
    expect(INVITATION_PREVIEW_QUERY_KEY("tok-123")).toEqual([
      "invitation-preview",
      "tok-123",
    ]);
  });

  it("exposes relative tenant RPC paths for workspace, members, and invites", () => {
    expect(apiClient.api.tenants.$path()).toBe("/api/tenants");
    expect(apiClient.api.tenants.active.$path()).toBe("/api/tenants/active");
    expect(apiClient.api.tenants.current.$path()).toBe("/api/tenants/current");
    expect(apiClient.api.tenants.current.members.$path()).toBe(
      "/api/tenants/current/members",
    );
    expect(apiClient.api.tenants.current.invitations.$path()).toBe(
      "/api/tenants/current/invitations",
    );
    expect(
      apiClient.api.tenants.invitations[":token"].$path({
        param: { token: "sample-token" },
      }),
    ).toBe("/api/tenants/invitations/sample-token");
    expect(
      apiClient.api.tenants.invitations[":token"].accept.$path({
        param: { token: "sample-token" },
      }),
    ).toBe("/api/tenants/invitations/sample-token/accept");
  });

  it("builds relative invite paths outside browser window context", () => {
    expect(buildInviteUrl("abc-token-123")).toBe("/invite/abc-token-123");
  });

  it("returns awaited invalidation promises from all tenant mutation onSuccess handlers", async () => {
    const queryClient = new QueryClient();
    const cases: Array<{
      name: string;
      build: () => { onSuccess: () => Promise<unknown> };
      expectedKeys: readonly (readonly unknown[])[];
    }> = [
      {
        name: "createTenant",
        build: () => buildCreateTenantMutationOptions(queryClient),
        expectedKeys: [ME_QUERY_KEY, TENANTS_QUERY_KEY, ["tenant"]],
      },
      {
        name: "switchTenant",
        build: () => buildSwitchTenantMutationOptions(queryClient),
        expectedKeys: [ME_QUERY_KEY, TENANTS_QUERY_KEY, ["tenant"]],
      },
      {
        name: "updateTenant",
        build: () => buildUpdateTenantMutationOptions(queryClient, "t-1"),
        expectedKeys: [ME_QUERY_KEY, TENANTS_QUERY_KEY],
      },
      {
        name: "deleteTenant",
        build: () => buildDeleteTenantMutationOptions(queryClient, "t-1"),
        expectedKeys: [ME_QUERY_KEY, TENANTS_QUERY_KEY, ["tenant"]],
      },
      {
        name: "removeMember",
        build: () => buildRemoveMemberMutationOptions(queryClient, "t-1"),
        expectedKeys: [TENANT_MEMBERS_QUERY_KEY("t-1")],
      },
      {
        name: "createInvitation",
        build: () => buildCreateInvitationMutationOptions(queryClient, "t-1"),
        expectedKeys: [TENANT_INVITATIONS_QUERY_KEY("t-1")],
      },
      {
        name: "revokeInvitation",
        build: () => buildRevokeInvitationMutationOptions(queryClient, "t-1"),
        expectedKeys: [TENANT_INVITATIONS_QUERY_KEY("t-1")],
      },
      {
        name: "acceptInvitation",
        build: () => buildAcceptInvitationMutationOptions(queryClient, "tok-1"),
        expectedKeys: [
          ME_QUERY_KEY,
          TENANTS_QUERY_KEY,
          ["tenant"],
          INVITATION_PREVIEW_QUERY_KEY("tok-1"),
        ],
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
});
// @strip:tenant:end
