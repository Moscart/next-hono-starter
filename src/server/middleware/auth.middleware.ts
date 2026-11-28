import type { Context, MiddlewareHandler } from "hono";
import { AppError } from "@/server/errors";
import {
  authAdapter,
  type AuthAdapter,
} from "@/server/modules/auth/auth.adapter";
import type { AppEnv } from "@/server/types";

async function populateSession(
  c: Context<AppEnv>,
  adapter: AuthAdapter,
): Promise<void> {
  const result = await adapter.getSessionFromHeaders(c.req.raw.headers);
  c.set("user", result?.user ?? null);
  c.set("session", result?.session ?? null);
}

/**
 * Resolves the current session via `AuthAdapter` and attaches neutral
 * `user` and `session` values (or `null` when unauthenticated) to Hono context.
 */
export function createAuthMiddleware(
  adapter: AuthAdapter = authAdapter,
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    await populateSession(c, adapter);
    await next();
  };
}

export const sessionMiddleware = createAuthMiddleware();

/**
 * Requires an authenticated session on the current request, resolving it via
 * `adapter` first if session middleware has not already populated context.
 */
export function requireAuth(
  adapter: AuthAdapter = authAdapter,
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    if (c.get("user") === undefined || c.get("session") === undefined) {
      await populateSession(c, adapter);
    }

    const user = c.get("user");
    const session = c.get("session");
    if (!user || !session) {
      throw AppError.unauthorized("Authentication required", "UNAUTHORIZED");
    }

    await next();
  };
}
