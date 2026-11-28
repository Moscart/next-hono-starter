"use client";

import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import type { InferResponseType } from "hono/client";
import { ME_QUERY_KEY } from "@/features/auth/hooks";
import { apiClient, unwrapApiResponse } from "@/lib/api-client";
// @strip:rbac:start
import { ApiClientError } from "@/lib/api-client";
// @strip:rbac:end
import type {
  CreateInvitationInput,
  CreateTenantInput,
  UpdateTenantInput,
} from "@/shared/schemas/tenant.schema";

export const TENANTS_QUERY_KEY = ["tenants"] as const;
export const TENANT_MEMBERS_QUERY_KEY = (tenantId?: string) =>
  ["tenant", tenantId ?? "current", "members"] as const;
export const TENANT_INVITATIONS_QUERY_KEY = (tenantId?: string) =>
  ["tenant", tenantId ?? "current", "invitations"] as const;
export const INVITATION_PREVIEW_QUERY_KEY = (token: string) =>
  ["invitation-preview", token] as const;

// @strip:rbac:start
export const TENANT_RBAC_ROLES_QUERY_KEY = (tenantId?: string) =>
  ["tenant", tenantId ?? "current", "rbac-roles"] as const;
// @strip:rbac:end

export type TenantSummaryItem = InferResponseType<
  typeof apiClient.api.tenants.$get,
  200
>["tenants"][number];

export type TenantMemberItem = InferResponseType<
  typeof apiClient.api.tenants.current.members.$get,
  200
>["members"][number];

export type TenantInvitationItem = InferResponseType<
  typeof apiClient.api.tenants.current.invitations.$get,
  200
>["invitations"][number];

export type InvitationPreviewData = InferResponseType<
  (typeof apiClient.api.tenants.invitations)[":token"]["$get"],
  200
>["invitation"];

// @strip:rbac:start
export type TenantRbacRoleItem = InferResponseType<
  typeof apiClient.api.rbac.roles.$get,
  200
>["roles"][number];
// @strip:rbac:end

function tenantRequestOptions(tenantId?: string) {
  return tenantId ? { headers: { "X-Tenant-Id": tenantId } } : undefined;
}

/**
 * Invalidates workspace-scoped TanStack Query caches and awaits all refetches
 * so caller navigation sees fresh `/api/me` and workspace state.
 */
export function invalidateTenantScopeQueries(
  queryClient: QueryClient,
  extraKeys: readonly (readonly unknown[])[] = [],
): Promise<void[]> {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY }),
    queryClient.invalidateQueries({ queryKey: TENANTS_QUERY_KEY }),
    queryClient.invalidateQueries({ queryKey: ["tenant"] }),
    // @strip:rbac:start
    queryClient.invalidateQueries({ queryKey: ["rbac"] }),
    // @strip:rbac:end
    ...extraKeys.map((queryKey) => queryClient.invalidateQueries({ queryKey })),
  ]);
}

export function buildCreateTenantMutationOptions(queryClient: QueryClient) {
  return {
    mutationFn: async (input: CreateTenantInput) =>
      unwrapApiResponse(await apiClient.api.tenants.$post({ json: input })),
    onSuccess: () => invalidateTenantScopeQueries(queryClient),
  };
}

export function buildSwitchTenantMutationOptions(queryClient: QueryClient) {
  return {
    mutationFn: async (tenantId: string) =>
      unwrapApiResponse(
        await apiClient.api.tenants.active.$post({ json: { tenantId } }),
      ),
    onSuccess: () => invalidateTenantScopeQueries(queryClient),
  };
}

export function buildUpdateTenantMutationOptions(
  queryClient: QueryClient,
  tenantId?: string,
) {
  return {
    mutationFn: async (input: UpdateTenantInput) =>
      unwrapApiResponse(
        await apiClient.api.tenants.current.$patch(
          { json: input },
          tenantRequestOptions(tenantId),
        ),
      ),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY }),
        queryClient.invalidateQueries({ queryKey: TENANTS_QUERY_KEY }),
      ]),
  };
}

export function buildDeleteTenantMutationOptions(
  queryClient: QueryClient,
  tenantId?: string,
) {
  return {
    mutationFn: async () =>
      unwrapApiResponse(
        await apiClient.api.tenants.current.$delete(
          undefined,
          tenantRequestOptions(tenantId),
        ),
      ),
    onSuccess: () => invalidateTenantScopeQueries(queryClient),
  };
}

// @strip:rbac:start
// @strip:rbac:fallback
// export function buildUpdateMemberRoleMutationOptions(
//   queryClient: QueryClient,
//   tenantId?: string,
// ) {
//   return {
//     mutationFn: async (input: { userId: string; role: "admin" | "member" }) =>
//       unwrapApiResponse(
//         await apiClient.api.tenants.current.members[":userId"].role.$patch(
//           {
//             param: { userId: input.userId },
//             json: { role: input.role },
//           },
//           tenantRequestOptions(tenantId),
//         ),
//       ),
//     onSuccess: () =>
//       Promise.all([
//         queryClient.invalidateQueries({
//           queryKey: TENANT_MEMBERS_QUERY_KEY(tenantId),
//         }),
//         queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY }),
//       ]),
//   };
// }
// @strip:rbac:end

export function buildRemoveMemberMutationOptions(
  queryClient: QueryClient,
  tenantId?: string,
) {
  return {
    mutationFn: async (userId: string) =>
      unwrapApiResponse(
        await apiClient.api.tenants.current.members[":userId"].$delete(
          { param: { userId } },
          tenantRequestOptions(tenantId),
        ),
      ),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({
          queryKey: TENANT_MEMBERS_QUERY_KEY(tenantId),
        }),
        // @strip:rbac:start
        queryClient.invalidateQueries({ queryKey: ["rbac"] }),
        // @strip:rbac:end
      ]),
  };
}

export function buildCreateInvitationMutationOptions(
  queryClient: QueryClient,
  tenantId?: string,
) {
  return {
    mutationFn: async (input: CreateInvitationInput) =>
      unwrapApiResponse(
        await apiClient.api.tenants.current.invitations.$post(
          { json: input },
          tenantRequestOptions(tenantId),
        ),
      ),
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: TENANT_INVITATIONS_QUERY_KEY(tenantId),
      }),
  };
}

export function buildRevokeInvitationMutationOptions(
  queryClient: QueryClient,
  tenantId?: string,
) {
  return {
    mutationFn: async (invitationId: string) =>
      unwrapApiResponse(
        await apiClient.api.tenants.current.invitations[
          ":invitationId"
        ].$delete({ param: { invitationId } }, tenantRequestOptions(tenantId)),
      ),
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: TENANT_INVITATIONS_QUERY_KEY(tenantId),
      }),
  };
}

export function buildAcceptInvitationMutationOptions(
  queryClient: QueryClient,
  token: string,
) {
  return {
    mutationFn: async () =>
      unwrapApiResponse(
        await apiClient.api.tenants.invitations[":token"].accept.$post({
          param: { token },
        }),
      ),
    onSuccess: () =>
      invalidateTenantScopeQueries(queryClient, [
        INVITATION_PREVIEW_QUERY_KEY(token),
      ]),
  };
}

/**
 * Lists all workspaces the current user belongs to via `GET /api/tenants`.
 */
export function useTenants(enabled = true) {
  return useQuery({
    queryKey: TENANTS_QUERY_KEY,
    enabled,
    queryFn: async () => unwrapApiResponse(await apiClient.api.tenants.$get()),
  });
}

/**
 * Creates a workspace via `POST /api/tenants` and refreshes active workspace state.
 */
export function useCreateTenant() {
  const queryClient = useQueryClient();
  return useMutation(buildCreateTenantMutationOptions(queryClient));
}

/**
 * Switches the active workspace via `POST /api/tenants/active`.
 */
export function useSwitchTenant() {
  const queryClient = useQueryClient();
  return useMutation(buildSwitchTenantMutationOptions(queryClient));
}

/**
 * Updates the active workspace name via `PATCH /api/tenants/current`.
 */
export function useUpdateTenant(tenantId?: string) {
  const queryClient = useQueryClient();
  return useMutation(buildUpdateTenantMutationOptions(queryClient, tenantId));
}

/**
 * Deletes the active workspace via `DELETE /api/tenants/current`.
 */
export function useDeleteTenant(tenantId?: string) {
  const queryClient = useQueryClient();
  return useMutation(buildDeleteTenantMutationOptions(queryClient, tenantId));
}

/**
 * Lists members of the active workspace via `GET /api/tenants/current/members`.
 */
export function useTenantMembers(tenantId?: string, enabled = true) {
  return useQuery({
    queryKey: TENANT_MEMBERS_QUERY_KEY(tenantId),
    enabled: Boolean(tenantId) && enabled,
    queryFn: async () =>
      unwrapApiResponse(
        await apiClient.api.tenants.current.members.$get(
          undefined,
          tenantRequestOptions(tenantId),
        ),
      ),
  });
}

// @strip:rbac:start
// @strip:rbac:fallback
// /**
//  * Updates a workspace member's tier role in Mode 2 (`admin` | `member`).
//  */
// export function useUpdateMemberRole(tenantId?: string) {
//   const queryClient = useQueryClient();
//   return useMutation(
//     buildUpdateMemberRoleMutationOptions(queryClient, tenantId),
//   );
// }
// @strip:rbac:end

/**
 * Removes a member from the active workspace via `DELETE /api/tenants/current/members/:userId`.
 */
export function useRemoveMember(tenantId?: string) {
  const queryClient = useQueryClient();
  return useMutation(buildRemoveMemberMutationOptions(queryClient, tenantId));
}

/**
 * Lists pending invitations for the active workspace via `GET /api/tenants/current/invitations`.
 */
export function useTenantInvitations(tenantId?: string, enabled = true) {
  return useQuery({
    queryKey: TENANT_INVITATIONS_QUERY_KEY(tenantId),
    enabled: Boolean(tenantId) && enabled,
    queryFn: async () => {
      const data = await unwrapApiResponse(
        await apiClient.api.tenants.current.invitations.$get(
          undefined,
          tenantRequestOptions(tenantId),
        ),
      );
      const fetchedAt = Date.now();
      return {
        invitations: data.invitations.map((invitation) => ({
          ...invitation,
          isExpired: new Date(invitation.expiresAt).getTime() <= fetchedAt,
        })),
      };
    },
  });
}

/**
 * Creates a workspace invitation via `POST /api/tenants/current/invitations`.
 */
export function useCreateInvitation(tenantId?: string) {
  const queryClient = useQueryClient();
  return useMutation(
    buildCreateInvitationMutationOptions(queryClient, tenantId),
  );
}

/**
 * Revokes a pending invitation via `DELETE /api/tenants/current/invitations/:invitationId`.
 */
export function useRevokeInvitation(tenantId?: string) {
  const queryClient = useQueryClient();
  return useMutation(
    buildRevokeInvitationMutationOptions(queryClient, tenantId),
  );
}

/**
 * Fetches public invitation metadata by token via `GET /api/tenants/invitations/:token`.
 */
export function useInvitationPreview(token: string) {
  return useQuery({
    queryKey: INVITATION_PREVIEW_QUERY_KEY(token),
    enabled: Boolean(token),
    queryFn: async () =>
      unwrapApiResponse(
        await apiClient.api.tenants.invitations[":token"].$get({
          param: { token },
        }),
      ),
  });
}

/**
 * Accepts a workspace invitation via `POST /api/tenants/invitations/:token/accept`.
 */
export function useAcceptInvitation(token: string) {
  const queryClient = useQueryClient();
  return useMutation(buildAcceptInvitationMutationOptions(queryClient, token));
}

// @strip:rbac:start
export interface TenantRbacRolesState {
  rbacDisabled: boolean;
  canSelectRole: boolean;
  roles: TenantRbacRoleItem[];
}

/**
 * Fetches tenant RBAC roles for the invite role selector, handling `403 RBAC_DISABLED`
 * or missing `role:read` permissions gracefully.
 */
export function useTenantRbacRoles(tenantId?: string, enabled = true) {
  return useQuery({
    queryKey: TENANT_RBAC_ROLES_QUERY_KEY(tenantId),
    enabled: Boolean(tenantId) && enabled,
    queryFn: async (): Promise<TenantRbacRolesState> => {
      try {
        const data = await unwrapApiResponse(
          await apiClient.api.rbac.roles.$get(
            undefined,
            tenantRequestOptions(tenantId),
          ),
        );
        return {
          rbacDisabled: false,
          canSelectRole: true,
          roles: data.roles,
        };
      } catch (error) {
        if (error instanceof ApiClientError && error.status === 403) {
          return {
            rbacDisabled: error.code === "RBAC_DISABLED",
            canSelectRole: false,
            roles: [],
          };
        }
        throw error;
      }
    },
  });
}
// @strip:rbac:end
