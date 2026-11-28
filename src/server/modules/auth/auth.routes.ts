import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { getAuthProvidersConfig } from "@/config/auth.config";
import { AppError, zodErrorHook } from "@/server/errors";
import { requireAuth } from "@/server/middleware/auth.middleware";
import type { AppEnv } from "@/server/types";
import { updateProfileSchema } from "@/shared/schemas/auth.schema";
import { getAuth } from "./auth";
import { updateUserProfile, type UpdateUserProfileFn } from "./auth.adapter";

export interface AuthRoutesDeps {
  handleAuthRequest?: (request: Request) => Promise<Response>;
  updateUserProfile?: UpdateUserProfileFn;
}

export function createAuthRoutes(deps: AuthRoutesDeps = {}) {
  const handleAuthRequest =
    deps.handleAuthRequest ??
    ((request: Request) => getAuth().handler(request));
  const updateProfile = deps.updateUserProfile ?? updateUserProfile;

  return new Hono<AppEnv>()
    .all("/auth/*", (c) => handleAuthRequest(c.req.raw))
    .get("/auth-config/providers", (c) => {
      const providers = getAuthProvidersConfig({
        GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
        GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET,
        GITHUB_CLIENT_ID: process.env.GITHUB_CLIENT_ID,
        GITHUB_CLIENT_SECRET: process.env.GITHUB_CLIENT_SECRET,
      });

      return c.json({
        emailPassword: providers.emailPassword,
        oauth: providers.oauth,
      });
    })
    .get("/me", requireAuth(), async (c) => {
      const user = c.get("user");
      if (!user) {
        throw AppError.unauthorized();
      }

      // @strip:tenant:start
      // Task 6 wires tenantService.getMeTenantState(...) here.
      // @strip:tenant:end

      // @strip:rbac:start
      // Task 5 wires rbacService.getMeRbacState(...) here.
      // @strip:rbac:end

      return c.json({
        user,
      });
    })
    .patch(
      "/me/profile",
      requireAuth(),
      zValidator("json", updateProfileSchema, zodErrorHook),
      async (c) => {
        const user = c.get("user");
        if (!user) {
          throw AppError.unauthorized();
        }

        const input = c.req.valid("json");
        const updatedUser = await updateProfile(user.id, input);

        return c.json({
          user: updatedUser,
        });
      },
    );
}

export const authRoutes = createAuthRoutes();
