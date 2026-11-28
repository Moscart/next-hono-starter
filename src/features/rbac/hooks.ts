"use client";

import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import type { InferResponseType } from "hono/client";
import { ME_QUERY_KEY, useMe } from "@/features/auth/hooks";
import { canAccess } from "@/features/rbac/can-access";
import { apiClient, unwrapApiResponse } from "@/lib/api-client";
import type { Permission } from "@/shared/permissions";
import type {
  CreateRoleInput,
  UpdateRoleInput,
} from "@/shared/schemas/rbac.schema";

// @strip:tenant:start
export const RBAC_ROLES_QUERY_KEY = (tenantId?: string) =>
  ["rbac", "roles", tenantId ?? "current"] as const;
export const RBAC_ASSIGNMENTS_QUERY_KEY = (tenantId?: string) =>
  ["rbac", "assignments", tenantId ?? "current"] as const;
// @strip:tenant:fallback
// export const RBAC_ROLES_QUERY_KEY = () => ["rbac", "roles"] as const;
// export const RBAC_ASSIGNMENTS_QUERY_KEY = () =>
//   ["rbac", "assignments"] as const;
// @strip:tenant:end

export type RbacRoleItem = InferResponseType<
  typeof apiClient.api.rbac.roles.$get,
  200
>["roles"][number];

export type RbacAssignmentItem = InferResponseType<
  typeof apiClient.api.rbac.assignments.$get,
  200
>["assignments"][number];

// @strip:tenant:start
function rbacRequestOptions(tenantId?: string) {
  return tenantId ? { headers: { "X-Tenant-Id": tenantId } } : undefined;
}
// @strip:tenant:fallback
// function rbacRequestOptions() {
//   return undefined;
// }
// @strip:tenant:end

/**
 * Invalidates RBAC and `/api/me` query caches and awaits all refetches so
 * callers awaiting `mutateAsync` never observe stale roles or permissions.
 */
export function invalidateRbacScopeQueries(
  queryClient: QueryClient,
  // @strip:tenant:start
  tenantId?: string,
  includeTenantRbacRoles = true,
  // @strip:tenant:end
): Promise<void[]> {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: ["rbac"] }),
    queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY }),
    // @strip:tenant:start
    ...(includeTenantRbacRoles
      ? [
          queryClient.invalidateQueries({
            queryKey: ["tenant", tenantId ?? "current", "rbac-roles"],
          }),
        ]
      : []),
    // @strip:tenant:end
  ]);
}

export function buildCreateRoleMutationOptions(
  queryClient: QueryClient,
  // @strip:tenant:start
  tenantId?: string,
  // @strip:tenant:end
) {
  return {
    mutationFn: async (input: CreateRoleInput) =>
      unwrapApiResponse(
        await apiClient.api.rbac.roles.$post(
          { json: input },
          // @strip:tenant:start
          rbacRequestOptions(tenantId),
          // @strip:tenant:fallback
          // rbacRequestOptions(),
          // @strip:tenant:end
        ),
      ),
    onSuccess: () =>
      // @strip:tenant:start
      invalidateRbacScopeQueries(queryClient, tenantId, true),
    // @strip:tenant:fallback
    // invalidateRbacScopeQueries(queryClient),
    // @strip:tenant:end
  };
}

export function buildUpdateRoleMutationOptions(
  queryClient: QueryClient,
  // @strip:tenant:start
  tenantId?: string,
  // @strip:tenant:end
) {
  return {
    mutationFn: async (input: { roleId: string; data: UpdateRoleInput }) =>
      unwrapApiResponse(
        await apiClient.api.rbac.roles[":roleId"].$patch(
          {
            param: { roleId: input.roleId },
            json: input.data,
          },
          // @strip:tenant:start
          rbacRequestOptions(tenantId),
          // @strip:tenant:fallback
          // rbacRequestOptions(),
          // @strip:tenant:end
        ),
      ),
    onSuccess: () =>
      // @strip:tenant:start
      invalidateRbacScopeQueries(queryClient, tenantId, true),
    // @strip:tenant:fallback
    // invalidateRbacScopeQueries(queryClient),
    // @strip:tenant:end
  };
}

export function buildDeleteRoleMutationOptions(
  queryClient: QueryClient,
  // @strip:tenant:start
  tenantId?: string,
  // @strip:tenant:end
) {
  return {
    mutationFn: async (roleId: string) =>
      unwrapApiResponse(
        await apiClient.api.rbac.roles[":roleId"].$delete(
          { param: { roleId } },
          // @strip:tenant:start
          rbacRequestOptions(tenantId),
          // @strip:tenant:fallback
          // rbacRequestOptions(),
          // @strip:tenant:end
        ),
      ),
    onSuccess: () =>
      // @strip:tenant:start
      invalidateRbacScopeQueries(queryClient, tenantId, true),
    // @strip:tenant:fallback
    // invalidateRbacScopeQueries(queryClient),
    // @strip:tenant:end
  };
}

export function buildAssignUserRolesMutationOptions(
  queryClient: QueryClient,
  // @strip:tenant:start
  tenantId?: string,
  // @strip:tenant:end
) {
  return {
    mutationFn: async (input: { userId: string; roleIds: string[] }) =>
      unwrapApiResponse(
        await apiClient.api.rbac.assignments[":userId"].$put(
          {
            param: { userId: input.userId },
            json: { roleIds: input.roleIds },
          },
          // @strip:tenant:start
          rbacRequestOptions(tenantId),
          // @strip:tenant:fallback
          // rbacRequestOptions(),
          // @strip:tenant:end
        ),
      ),
    onSuccess: () =>
      // @strip:tenant:start
      invalidateRbacScopeQueries(queryClient, tenantId, false),
    // @strip:tenant:fallback
    // invalidateRbacScopeQueries(queryClient),
    // @strip:tenant:end
  };
}

/**
 * Exposes the current user's effective RBAC permissions, roles, and a `can()`
 * helper backed by `/api/me`.
 */
export function usePermissions() {
  const meQuery = useMe();
  const data = meQuery.data;
  const rbacEnabled = data?.rbacEnabled ?? false;
  const permissions = data?.permissions ?? [];
  const roles = data?.roles ?? [];
  // @strip:tenant:start
  const isOwner = data?.membership?.role === "owner";
  // @strip:tenant:fallback
  // const isOwner = false;
  // @strip:tenant:end

  function can(permission: Permission, allowWhenDisabled = true): boolean {
    if (!data) {
      return false;
    }
    if (!rbacEnabled) {
      return allowWhenDisabled;
    }
    return canAccess({
      rbacEnabled,
      permissions,
      required: permission,
      isOwner,
    });
  }

  return {
    data,
    isPending: meQuery.isPending,
    isError: meQuery.isError,
    error: meQuery.error,
    rbacEnabled,
    permissions,
    roles,
    isOwner,
    can,
  };
}

/**
 * Lists RBAC roles and their permissions via `GET /api/rbac/roles`.
 */
export function useRoles(enabled = true) {
  const meQuery = useMe();
  const rbacEnabled = meQuery.data?.rbacEnabled ?? false;
  // @strip:tenant:start
  const tenantId = meQuery.data?.activeTenant?.id;
  return useQuery({
    queryKey: RBAC_ROLES_QUERY_KEY(tenantId),
    enabled: enabled && rbacEnabled && Boolean(tenantId),
    queryFn: async () =>
      unwrapApiResponse(
        await apiClient.api.rbac.roles.$get(
          undefined,
          rbacRequestOptions(tenantId),
        ),
      ),
  });
  // @strip:tenant:fallback
  // return useQuery({
  //   queryKey: RBAC_ROLES_QUERY_KEY(),
  //   enabled: enabled && rbacEnabled,
  //   queryFn: async () =>
  //     unwrapApiResponse(await apiClient.api.rbac.roles.$get()),
  // });
  // @strip:tenant:end
}

/**
 * Creates a custom RBAC role via `POST /api/rbac/roles`.
 */
export function useCreateRole() {
  const queryClient = useQueryClient();
  // @strip:tenant:start
  const { data: me } = useMe();
  const tenantId = me?.activeTenant?.id;
  return useMutation(buildCreateRoleMutationOptions(queryClient, tenantId));
  // @strip:tenant:fallback
  // return useMutation(buildCreateRoleMutationOptions(queryClient));
  // @strip:tenant:end
}

/**
 * Updates an RBAC role's metadata or permissions via `PATCH /api/rbac/roles/:roleId`.
 */
export function useUpdateRole() {
  const queryClient = useQueryClient();
  // @strip:tenant:start
  const { data: me } = useMe();
  const tenantId = me?.activeTenant?.id;
  return useMutation(buildUpdateRoleMutationOptions(queryClient, tenantId));
  // @strip:tenant:fallback
  // return useMutation(buildUpdateRoleMutationOptions(queryClient));
  // @strip:tenant:end
}

/**
 * Deletes a custom RBAC role via `DELETE /api/rbac/roles/:roleId`.
 */
export function useDeleteRole() {
  const queryClient = useQueryClient();
  // @strip:tenant:start
  const { data: me } = useMe();
  const tenantId = me?.activeTenant?.id;
  return useMutation(buildDeleteRoleMutationOptions(queryClient, tenantId));
  // @strip:tenant:fallback
  // return useMutation(buildDeleteRoleMutationOptions(queryClient));
  // @strip:tenant:end
}

/**
 * Lists user role assignments via `GET /api/rbac/assignments`.
 */
export function useRoleAssignments(enabled = true) {
  const meQuery = useMe();
  const rbacEnabled = meQuery.data?.rbacEnabled ?? false;
  // @strip:tenant:start
  const tenantId = meQuery.data?.activeTenant?.id;
  return useQuery({
    queryKey: RBAC_ASSIGNMENTS_QUERY_KEY(tenantId),
    enabled: enabled && rbacEnabled && Boolean(tenantId),
    queryFn: async () =>
      unwrapApiResponse(
        await apiClient.api.rbac.assignments.$get(
          undefined,
          rbacRequestOptions(tenantId),
        ),
      ),
  });
  // @strip:tenant:fallback
  // return useQuery({
  //   queryKey: RBAC_ASSIGNMENTS_QUERY_KEY(),
  //   enabled: enabled && rbacEnabled,
  //   queryFn: async () =>
  //     unwrapApiResponse(await apiClient.api.rbac.assignments.$get()),
  // });
  // @strip:tenant:end
}

/**
 * Replaces a user's assigned RBAC roles via `PUT /api/rbac/assignments/:userId`.
 */
export function useAssignUserRoles() {
  const queryClient = useQueryClient();
  // @strip:tenant:start
  const { data: me } = useMe();
  const tenantId = me?.activeTenant?.id;
  return useMutation(
    buildAssignUserRolesMutationOptions(queryClient, tenantId),
  );
  // @strip:tenant:fallback
  // return useMutation(buildAssignUserRolesMutationOptions(queryClient));
  // @strip:tenant:end
}
