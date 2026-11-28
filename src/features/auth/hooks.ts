"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiClient, unwrapApiResponse } from "@/lib/api-client";
import type { UpdateProfileInput } from "@/shared/schemas/auth.schema";
import type { AuthUser } from "@/shared/types/auth";

export const ME_QUERY_KEY = ["me"] as const;
export const AUTH_PROVIDERS_QUERY_KEY = ["auth-providers"] as const;

/**
 * Fetches the authenticated user's `/api/me` bootstrap payload via Hono RPC.
 */
export function useMe() {
  return useQuery({
    queryKey: ME_QUERY_KEY,
    queryFn: async () => unwrapApiResponse(await apiClient.api.me.$get()),
  });
}

/**
 * Fetches enabled authentication providers from `/api/auth-config/providers`.
 */
export function useAuthProviders() {
  return useQuery({
    queryKey: AUTH_PROVIDERS_QUERY_KEY,
    queryFn: async () =>
      unwrapApiResponse(await apiClient.api["auth-config"].providers.$get()),
    staleTime: 5 * 60 * 1000,
  });
}

/**
 * Updates the current user's profile via `PATCH /api/me/profile` and syncs the `me` cache.
 */
export function useUpdateProfile() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: UpdateProfileInput) => {
      const res = await apiClient.api.me.profile.$patch({ json: input });
      return unwrapApiResponse(res);
    },
    onSuccess: (data) => {
      queryClient.setQueryData<{ user: AuthUser } | undefined>(
        ME_QUERY_KEY,
        (prev) => (prev ? { ...prev, user: data.user } : undefined),
      );
      void queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY });
    },
  });
}
