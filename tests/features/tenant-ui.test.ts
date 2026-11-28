import { describe, expect, it } from "vitest";
import { ME_QUERY_KEY } from "@/features/auth/hooks";
import { apiClient } from "@/lib/api-client";
// @strip:tenant:start
import { buildInviteUrl } from "@/features/tenant/components/InviteMemberDialog";
import {
  INVITATION_PREVIEW_QUERY_KEY,
  TENANT_INVITATIONS_QUERY_KEY,
  TENANT_MEMBERS_QUERY_KEY,
  TENANTS_QUERY_KEY,
} from "@/features/tenant/hooks";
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
});
// @strip:tenant:end
