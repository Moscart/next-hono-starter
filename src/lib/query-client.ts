"use client";

import { createElement, type ReactNode } from "react";
import {
  environmentManager,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import { ApiClientError } from "./api-client";

/**
 * Creates a configured TanStack Query client instance.
 */
export function makeQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 60 * 1000,
        retry: (failureCount, error) => {
          if (
            error instanceof ApiClientError &&
            (error.status === 401 ||
              error.status === 403 ||
              error.status === 404)
          ) {
            return false;
          }
          return failureCount < 1;
        },
      },
    },
  });
}

let browserQueryClient: QueryClient | undefined;

/**
 * Returns an isolated QueryClient per SSR request and a singleton in the browser.
 */
export function getQueryClient(): QueryClient {
  if (environmentManager.isServer()) {
    return makeQueryClient();
  }

  if (!browserQueryClient) {
    browserQueryClient = makeQueryClient();
  }

  return browserQueryClient;
}

/**
 * Provides TanStack Query context to Client Components across the App Router tree.
 */
export function QueryProvider({ children }: { children: ReactNode }) {
  const queryClient = getQueryClient();

  return createElement(QueryClientProvider, { client: queryClient }, children);
}
