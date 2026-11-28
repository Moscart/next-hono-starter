import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { getAuthProvidersConfig } from "@/config/auth.config";
import { getEnv, type Env } from "@/config/env";
import { accounts, getDb, sessions, users, verifications } from "@/db";
// @strip:rbac:start
import { bootstrapGlobalUser } from "@/server/modules/rbac/rbac.bootstrap";
// @strip:rbac:end

function buildSocialProviders(env: Env) {
  const providers = getAuthProvidersConfig(env);
  return {
    ...(providers.google ? { google: providers.google } : {}),
    ...(providers.github ? { github: providers.github } : {}),
  };
}

function createAuth() {
  const env = getEnv();
  if (!env.BETTER_AUTH_SECRET) {
    throw new Error("BETTER_AUTH_SECRET is required to initialize Better Auth");
  }

  return betterAuth({
    basePath: "/api/auth",
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BETTER_AUTH_URL,
    database: drizzleAdapter(getDb(), {
      provider: "pg",
      schema: { users, sessions, accounts, verifications },
      usePlural: true,
    }),
    // Email verification is disabled by default; plug in `emailVerification.sendVerificationEmail` here when adding SMTP/Resend.
    emailAndPassword: {
      enabled: true,
    },
    socialProviders: buildSocialProviders(env),
    // @strip:rbac:start
    databaseHooks: {
      user: {
        create: {
          after: async (user) => {
            await bootstrapGlobalUser(user.id);
          },
        },
      },
    },
    // @strip:rbac:end
  });
}

export type AuthInstance = ReturnType<typeof createAuth>;

let cachedAuth: AuthInstance | undefined;

/**
 * Lazily initializes and caches the Better Auth instance on first runtime use.
 * Safe to import during build phases without runtime secrets.
 */
export function getAuth(): AuthInstance {
  if (!cachedAuth) {
    cachedAuth = createAuth();
  }
  return cachedAuth;
}
