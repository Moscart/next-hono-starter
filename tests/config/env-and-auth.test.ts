import { describe, expect, it } from "vitest";
import { getAuthProvidersConfig } from "@/config/auth.config";
import { parseEnv } from "@/config/env";
// @strip:rbac:start
import { features, getFeatures } from "@/config/features";
// @strip:rbac:end
import { updateProfileSchema } from "@/shared/schemas/auth.schema";

const BASE_RUNTIME_ENV = {
  DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/app",
  BETTER_AUTH_SECRET: "super-secret-value-for-testing-1234",
};

describe("env configuration", () => {
  it("allows missing DATABASE_URL and BETTER_AUTH_SECRET during Next.js production build", () => {
    const env = parseEnv({ NEXT_PHASE: "phase-production-build" });
    expect(env.DATABASE_URL).toBeUndefined();
    expect(env.BETTER_AUTH_SECRET).toBeUndefined();
    expect(env.BETTER_AUTH_URL).toBe("http://localhost:3000");
  });

  it("allows missing DATABASE_URL and BETTER_AUTH_SECRET when SKIP_ENV_VALIDATION=1", () => {
    const env = parseEnv({ SKIP_ENV_VALIDATION: "1" });
    expect(env.DATABASE_URL).toBeUndefined();
    expect(env.BETTER_AUTH_SECRET).toBeUndefined();
  });

  it("throws at runtime when DATABASE_URL or BETTER_AUTH_SECRET is missing", () => {
    expect(() => parseEnv({})).toThrow();
    expect(() =>
      parseEnv({ DATABASE_URL: BASE_RUNTIME_ENV.DATABASE_URL }),
    ).toThrow();
    expect(() =>
      parseEnv({ BETTER_AUTH_SECRET: BASE_RUNTIME_ENV.BETTER_AUTH_SECRET }),
    ).toThrow();
  });

  // @strip:rbac:start
  it('parses RBAC_ENABLED ("false" -> false, "true" -> true, unset -> true)', () => {
    expect(parseEnv(BASE_RUNTIME_ENV).RBAC_ENABLED).toBe(true);
    expect(
      parseEnv({ ...BASE_RUNTIME_ENV, RBAC_ENABLED: "true" }).RBAC_ENABLED,
    ).toBe(true);
    expect(
      parseEnv({ ...BASE_RUNTIME_ENV, RBAC_ENABLED: "false" }).RBAC_ENABLED,
    ).toBe(false);
  });
  // @strip:rbac:end
});

// @strip:rbac:start
describe("features configuration", () => {
  it("reads rbacEnabled via getFeatures() and features getter", () => {
    const originalRbacEnabled = process.env.RBAC_ENABLED;

    try {
      delete process.env.RBAC_ENABLED;
      expect(getFeatures()).toEqual({ rbacEnabled: true });
      expect(features.rbacEnabled).toBe(true);

      process.env.RBAC_ENABLED = "false";
      expect(getFeatures()).toEqual({ rbacEnabled: false });
      expect(features.rbacEnabled).toBe(false);
    } finally {
      if (originalRbacEnabled === undefined) {
        delete process.env.RBAC_ENABLED;
      } else {
        process.env.RBAC_ENABLED = originalRbacEnabled;
      }
    }
  });
});
// @strip:rbac:end

describe("auth providers configuration", () => {
  it("registers OAuth providers only when BOTH clientId and clientSecret are present", () => {
    const none = getAuthProvidersConfig({});
    expect(none.emailPassword).toBe(true);
    expect(none.google).toBeNull();
    expect(none.github).toBeNull();
    expect(none.oauth).toEqual([]);

    const partial = getAuthProvidersConfig({
      GOOGLE_CLIENT_ID: "google-id-only",
      GOOGLE_CLIENT_SECRET: "",
      GITHUB_CLIENT_SECRET: "github-secret-only",
    });
    expect(partial.google).toBeNull();
    expect(partial.github).toBeNull();
    expect(partial.oauth).toEqual([]);

    const full = getAuthProvidersConfig({
      GOOGLE_CLIENT_ID: "google-id",
      GOOGLE_CLIENT_SECRET: "google-secret",
      GITHUB_CLIENT_ID: "github-id",
      GITHUB_CLIENT_SECRET: "github-secret",
    });
    expect(full.google).toEqual({
      clientId: "google-id",
      clientSecret: "google-secret",
    });
    expect(full.github).toEqual({
      clientId: "github-id",
      clientSecret: "github-secret",
    });
    expect(full.oauth).toEqual([
      { id: "google", name: "Google" },
      { id: "github", name: "GitHub" },
    ]);
  });
});

describe("auth schemas", () => {
  it("validates updateProfileSchema", () => {
    expect(
      updateProfileSchema.safeParse({ name: "Ada Lovelace" }).success,
    ).toBe(true);
    expect(updateProfileSchema.safeParse({ name: "   " }).success).toBe(false);
  });
});
