import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { Hono } from "hono";
import { hc } from "hono/client";
import { NextRequest } from "next/server";
import ts from "typescript";
import { afterEach, describe, expect, it, vi } from "vitest";
import { proxy, config as proxyConfig } from "@/proxy";
import { app, type AppType } from "@/server/app";
import { AppError, handleAppError, zodErrorHook } from "@/server/errors";
import {
  createAuthMiddleware,
  requireAuth,
  sessionMiddleware,
} from "@/server/middleware/auth.middleware";
import {
  authAdapter,
  mapAuthSessionResult,
  type AuthAdapter,
} from "@/server/modules/auth/auth.adapter";
import { createAuthRoutes } from "@/server/modules/auth/auth.routes";
import type { AppEnv } from "@/server/types";
import type { AuthSession, AuthUser } from "@/shared/types/auth";

const SERVER_DIR = path.resolve(process.cwd(), "src/server");

async function collectTsFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const files: string[] = [];

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectTsFiles(fullPath)));
      continue;
    }
    if (entry.isFile() && /\.(ts|tsx|mts|cts)$/.test(entry.name)) {
      files.push(fullPath);
    }
  }

  return files;
}

describe("Task 4: health, providers, error handling, auth middleware & proxy", () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  describe("GET /api/health", () => {
    it("returns 200 { status: 'ok' } even without DB or auth secrets configured", async () => {
      delete process.env.DATABASE_URL;
      delete process.env.BETTER_AUTH_SECRET;

      const res = await app.request("/api/health");
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ status: "ok" });
    });
  });

  describe("GET /api/auth-config/providers", () => {
    it("returns only emailPassword when OAuth env vars are unset or partial", async () => {
      delete process.env.DATABASE_URL;
      delete process.env.BETTER_AUTH_SECRET;
      delete process.env.GOOGLE_CLIENT_ID;
      delete process.env.GOOGLE_CLIENT_SECRET;
      process.env.GITHUB_CLIENT_ID = "github-only-id";
      delete process.env.GITHUB_CLIENT_SECRET;

      const res = await app.request("/api/auth-config/providers");
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        emailPassword: true,
        oauth: [],
      });
    });

    it("exposes active OAuth providers without leaking client secrets or IDs", async () => {
      process.env.GOOGLE_CLIENT_ID = "google-client-id-secret";
      process.env.GOOGLE_CLIENT_SECRET = "google-client-secret-value";
      process.env.GITHUB_CLIENT_ID = "github-client-id-secret";
      process.env.GITHUB_CLIENT_SECRET = "github-client-secret-value";

      const res = await app.request("/api/auth-config/providers");
      expect(res.status).toBe(200);

      const text = await res.text();
      expect(text).not.toContain("google-client-id-secret");
      expect(text).not.toContain("google-client-secret-value");
      expect(text).not.toContain("github-client-id-secret");
      expect(text).not.toContain("github-client-secret-value");

      expect(JSON.parse(text)).toEqual({
        emailPassword: true,
        oauth: [
          { id: "google", name: "Google" },
          { id: "github", name: "GitHub" },
        ],
      });
    });
  });

  describe("error envelope & zodErrorHook", () => {
    it("formats AppError into consistent JSON error envelope", async () => {
      const testApp = new Hono<AppEnv>()
        .onError(handleAppError)
        .get("/forbidden", () => {
          throw new AppError(403, "FORBIDDEN", "Access denied", {
            resource: "workspace",
          });
        })
        .get("/boom", () => {
          throw new Error("Sensitive database connection string leak");
        });

      const forbiddenRes = await testApp.request("/forbidden");
      expect(forbiddenRes.status).toBe(403);
      expect(await forbiddenRes.json()).toEqual({
        error: {
          code: "FORBIDDEN",
          message: "Access denied",
          details: { resource: "workspace" },
        },
      });

      const boomRes = await testApp.request("/boom");
      expect(boomRes.status).toBe(500);
      const boomText = await boomRes.text();
      expect(boomText).not.toContain(
        "Sensitive database connection string leak",
      );
      expect(JSON.parse(boomText)).toEqual({
        error: {
          code: "INTERNAL_SERVER_ERROR",
          message: "An unexpected error occurred",
        },
      });
    });

    it("returns 404 JSON error envelope for unknown /api routes", async () => {
      const res = await app.request("/api/non-existent-route");
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({
        error: {
          code: "NOT_FOUND",
          message: "Route not found",
        },
      });
    });

    it("zodErrorHook returns 400 VALIDATION_ERROR on invalid PATCH /api/me/profile payload", async () => {
      const mockAdapter: AuthAdapter = {
        async getSessionFromHeaders() {
          return {
            user: {
              id: "user_1",
              email: "ada@example.com",
              name: "Ada Lovelace",
              image: null,
            },
            session: {
              id: "sess_1",
              userId: "user_1",
              expiresAt: new Date("2030-01-01T00:00:00.000Z"),
            },
          };
        },
      };

      const testApp = new Hono<AppEnv>()
        .basePath("/api")
        .onError(handleAppError)
        .use("*", createAuthMiddleware(mockAdapter))
        .route("/", createAuthRoutes());

      const res = await testApp.request("/api/me/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "   ", image: "not-a-url" }),
      });

      expect(res.status).toBe(400);
      const body = (await res.json()) as {
        error: {
          code: string;
          message: string;
          details?: { fieldErrors?: Record<string, string[]> };
        };
      };
      expect(body.error.code).toBe("VALIDATION_ERROR");
      expect(body.error.message).toBeTruthy();
      expect(body.error.details?.fieldErrors).toBeDefined();
      expect(zodErrorHook).toBeTypeOf("function");
    });
  });

  describe("auth middleware, neutral AuthUser & auth routes", () => {
    it("returns 401 UNAUTHORIZED when unauthenticated", async () => {
      const res = await app.request("/api/me");
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({
        error: {
          code: "UNAUTHORIZED",
          message: "Authentication required",
        },
      });
    });

    it("sessionMiddleware sets null user/session when unauthenticated and requireAuth injects neutral AuthUser when authenticated", async () => {
      const mockUser: AuthUser = {
        id: "user_42",
        email: "grace@example.com",
        name: "Grace Hopper",
        image: "https://example.com/grace.png",
      };
      const mockSession: AuthSession = {
        id: "sess_42",
        userId: "user_42",
        expiresAt: new Date("2030-01-01T00:00:00.000Z"),
      };

      const unauthAdapter: AuthAdapter = {
        async getSessionFromHeaders() {
          return null;
        },
      };

      const unauthApp = new Hono<AppEnv>()
        .onError(handleAppError)
        .use("*", createAuthMiddleware(unauthAdapter))
        .get("/optional", (c) =>
          c.json({ user: c.get("user"), session: c.get("session") }),
        )
        .get("/protected", requireAuth(), (c) =>
          c.json({ user: c.get("user") }),
        );

      const optionalRes = await unauthApp.request("/optional");
      expect(optionalRes.status).toBe(200);
      expect(await optionalRes.json()).toEqual({ user: null, session: null });

      const protectedFailRes = await unauthApp.request("/protected");
      expect(protectedFailRes.status).toBe(401);
      expect(await protectedFailRes.json()).toEqual({
        error: {
          code: "UNAUTHORIZED",
          message: "Authentication required",
        },
      });

      const authAdapterMock: AuthAdapter = {
        async getSessionFromHeaders(headers) {
          if (headers.get("x-test-auth") !== "valid") {
            return null;
          }
          return { user: mockUser, session: mockSession };
        },
      };

      const authApp = new Hono<AppEnv>()
        .basePath("/api")
        .onError(handleAppError)
        .use("*", createAuthMiddleware(authAdapterMock))
        .route(
          "/",
          createAuthRoutes({
            updateUserProfile: async (userId, input) => ({
              id: userId,
              email: mockUser.email,
              name: input.name,
              image: input.image ? input.image : null,
            }),
            // @strip:tenant:start
            getMeTenantState: async () => ({
              tenants: [],
              activeTenant: null,
              membership: null,
            }),
            // @strip:tenant:end
            // @strip:rbac:start
            getMeRbacState: async () => ({
              rbacEnabled: true,
              roles: [],
              permissions: [],
            }),
            // @strip:rbac:end
          }),
        );

      const meRes = await authApp.request("/api/me", {
        headers: { "x-test-auth": "valid" },
      });
      expect(meRes.status).toBe(200);
      expect(await meRes.json()).toEqual({
        user: mockUser,
        // @strip:tenant:start
        tenants: [],
        activeTenant: null,
        membership: null,
        // @strip:tenant:end
        // @strip:rbac:start
        rbacEnabled: true,
        roles: [],
        permissions: [],
        // @strip:rbac:end
      });

      const patchRes = await authApp.request("/api/me/profile", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "x-test-auth": "valid",
        },
        body: JSON.stringify({ name: "Rear Admiral Grace", image: "" }),
      });
      expect(patchRes.status).toBe(200);
      expect(await patchRes.json()).toEqual({
        user: {
          id: "user_42",
          email: "grace@example.com",
          name: "Rear Admiral Grace",
          image: null,
        },
      });
      expect(sessionMiddleware).toBeTypeOf("function");
    });

    it("maps Better Auth session payload strictly to neutral AuthUser and AuthSession", async () => {
      expect(await authAdapter.getSessionFromHeaders(new Headers())).toBeNull();

      const expiresAt = new Date("2030-05-01T00:00:00.000Z");
      const mapped = mapAuthSessionResult({
        user: {
          id: "u1",
          email: "linus@example.com",
          name: "Linus",
          image: undefined,
          emailVerified: true,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
        session: {
          id: "s1",
          userId: "u1",
          expiresAt,
          token: "secret-session-token",
          ipAddress: "127.0.0.1",
          userAgent: "vitest",
        },
      });

      expect(mapped).toEqual({
        user: {
          id: "u1",
          email: "linus@example.com",
          name: "Linus",
          image: null,
        },
        session: {
          id: "s1",
          userId: "u1",
          expiresAt,
        },
      });
      expect(Object.keys(mapped!.user).sort()).toEqual([
        "email",
        "id",
        "image",
        "name",
      ]);
      expect(Object.keys(mapped!.session).sort()).toEqual([
        "expiresAt",
        "id",
        "userId",
      ]);
    });

    it("delegates /api/auth/* requests to Better Auth handler", async () => {
      const handleAuthRequest = vi.fn(
        async (req: Request) =>
          new Response(
            JSON.stringify({ ok: true, path: new URL(req.url).pathname }),
            {
              status: 200,
              headers: { "Content-Type": "application/json" },
            },
          ),
      );

      const testApp = new Hono<AppEnv>()
        .basePath("/api")
        .route("/", createAuthRoutes({ handleAuthRequest }));

      const res = await testApp.request("/api/auth/ok");
      expect(res.status).toBe(200);
      expect(handleAuthRequest).toHaveBeenCalledTimes(1);
      expect(await res.json()).toEqual({ ok: true, path: "/api/auth/ok" });
    });

    it("lazily initializes Better Auth without nextCookies() and supports Hono RPC hc<AppType>", async () => {
      const client = hc<AppType>("http://localhost", {
        fetch: (input: RequestInfo | URL, init?: RequestInit) =>
          Promise.resolve(app.request(input, init)),
      });

      const healthRes = await client.api.health.$get();
      expect(healthRes.status).toBe(200);
      expect(await healthRes.json()).toEqual({ status: "ok" });

      process.env.DATABASE_URL =
        "postgresql://postgres:postgres@localhost:5432/next_hono_starter";
      process.env.BETTER_AUTH_SECRET = "test-secret-with-enough-length-1234";
      process.env.GOOGLE_CLIENT_ID = "google-id";
      process.env.GOOGLE_CLIENT_SECRET = "google-secret";
      delete process.env.GITHUB_CLIENT_ID;
      delete process.env.GITHUB_CLIENT_SECRET;
      vi.resetModules();

      const { getAuth } = await import("@/server/modules/auth/auth");
      const { getPool } = await import("@/db");

      try {
        const auth = getAuth();
        expect(getAuth()).toBe(auth);
        expect(auth.options.emailAndPassword?.enabled).toBe(true);
        expect(auth.options.socialProviders).toHaveProperty("google");
        expect(auth.options.socialProviders).not.toHaveProperty("github");
        const plugins =
          "plugins" in auth.options && Array.isArray(auth.options.plugins)
            ? (auth.options.plugins as Array<{ id: string }>)
            : [];
        expect(plugins.some((plugin) => plugin.id === "next-cookies")).toBe(
          false,
        );
      } finally {
        await getPool().end();
        const globalForDb = globalThis as unknown as {
          __nextHonoPgPool?: unknown;
          __nextHonoDrizzleDb?: unknown;
        };
        delete globalForDb.__nextHonoPgPool;
        delete globalForDb.__nextHonoDrizzleDb;
        vi.resetModules();
      }
    });
  });

  describe("Next.js 16 proxy (src/proxy.ts)", () => {
    it("exports matcher for /dashboard/:path* and /settings/:path*", () => {
      expect(proxyConfig.matcher).toEqual([
        "/dashboard/:path*",
        "/settings/:path*",
      ]);
    });

    it("redirects unauthenticated visitors to /login with callbackUrl", () => {
      const req = new NextRequest(
        "http://localhost:3000/settings/roles?tab=assignments",
      );
      const res = proxy(req);

      expect(res.status).toBe(307);
      const location = res.headers.get("location");
      expect(location).toBe(
        "http://localhost:3000/login?callbackUrl=%2Fsettings%2Froles%3Ftab%3Dassignments",
      );
    });

    it("allows requests with Better Auth session cookie to proceed", () => {
      const req = new NextRequest("http://localhost:3000/dashboard", {
        headers: {
          cookie: "better-auth.session_token=test-cookie-value",
        },
      });
      const res = proxy(req);

      expect(res.status).toBe(200);
      expect(res.headers.get("location")).toBeNull();
    });
  });

  describe("Review Focus #2: src/server/ import isolation", () => {
    it("contains zero next/* or better-auth/next-js imports in src/server/, and zero better-auth imports outside src/server/modules/auth/", async () => {
      const files = await collectTsFiles(SERVER_DIR);
      expect(files.length).toBeGreaterThan(0);

      for (const filePath of files) {
        const relPath = path
          .relative(SERVER_DIR, filePath)
          .split(path.sep)
          .join("/");
        const source = await readFile(filePath, "utf8");
        const info = ts.preProcessFile(source, true, true);
        const importedModules = info.importedFiles.map((item) => item.fileName);

        for (const specifier of importedModules) {
          const isNextImport =
            specifier === "next" || specifier.startsWith("next/");
          expect(
            isNextImport,
            `Forbidden Next.js import "${specifier}" in src/server/${relPath}`,
          ).toBe(false);

          const isBetterAuthNextJs =
            specifier === "better-auth/next-js" ||
            specifier.includes("better-auth/integrations/next");
          expect(
            isBetterAuthNextJs,
            `Forbidden Better Auth Next.js import "${specifier}" in src/server/${relPath}`,
          ).toBe(false);

          const isOutsideAuthModule = !relPath.startsWith("modules/auth/");
          const isBetterAuthImport =
            specifier === "better-auth" ||
            specifier.startsWith("better-auth/") ||
            specifier === "@better-auth" ||
            specifier.startsWith("@better-auth/");

          if (isOutsideAuthModule) {
            expect(
              isBetterAuthImport,
              `Forbidden Better Auth import "${specifier}" outside src/server/modules/auth/ in src/server/${relPath}`,
            ).toBe(false);
          }
        }
      }
    });
  });
});
