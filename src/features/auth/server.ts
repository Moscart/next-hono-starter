import "server-only";
import { headers } from "next/headers";
import {
  authAdapter,
  type AuthSessionResult,
} from "@/server/modules/auth/auth.adapter";

/**
 * Reads the current authenticated session from incoming request headers via the neutral auth adapter.
 */
export async function getServerSession(): Promise<AuthSessionResult | null> {
  const requestHeaders = await headers();
  return authAdapter.getSessionFromHeaders(requestHeaders);
}
