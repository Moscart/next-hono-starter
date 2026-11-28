import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { getAuthProvidersConfig } from "@/config/auth.config";
import { AppError, zodErrorHook } from "@/server/errors";
import { requireAuth } from "@/server/middleware/auth.middleware";
import type { AppEnv } from "@/server/types";
import { updateProfileSchema } from "@/shared/schemas/auth.schema";
import { getAuth } from "./auth";
import { updateUserProfile, type UpdateUserProfileFn } from "./auth.adapter";
// @strip:tenant:start
import { extractRequestedTenantIdFromHeaders } from "@/server/middleware/tenant.middleware";
import {
  tenantService,
  type GetMeTenantStateFn,
} from "@/server/modules/tenant/tenant.service";
// @strip:tenant:end
// @strip:rbac:start
import {
  extractRequestedTenantId,
  rbacService,
  type GetMeRbacStateFn,
} from "@/server/modules/rbac/rbac.service";
// @strip:rbac:end

export interface AuthRoutesDeps {
  handleAuthRequest?: (request: Request) => Promise<Response>;
  updateUserProfile?: UpdateUserProfileFn;
  // @strip:tenant:start
  getMeTenantState?: GetMeTenantStateFn;
  // @strip:tenant:end
  // @strip:rbac:start
  getMeRbacState?: GetMeRbacStateFn;
  // @strip:rbac:end
}

export function createAuthRoutes(deps: AuthRoutesDeps = {}) {
  const handleAuthRequest =
    deps.handleAuthRequest ??
    ((request: Request) => getAuth().handler(request));
  const updateProfile = deps.updateUserProfile ?? updateUserProfile;
  // @strip:tenant:start
  const getMeTenantState =
    deps.getMeTenantState ?? tenantService.getMeTenantState;
  // @strip:tenant:end
  // @strip:rbac:start
  const getMeRbacState = deps.getMeRbacState ?? rbacService.getMeRbacState;
  // @strip:rbac:end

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
      const tenantState = await getMeTenantState(
        user.id,
        extractRequestedTenantIdFromHeaders(c.req.raw.headers),
      );
      // @strip:tenant:end

      // @strip:rbac:start
      const rbacState = await getMeRbacState(
        user.id,
        extractRequestedTenantId(c.req.raw.headers),
      );
      // @strip:rbac:end

      return c.json({
        user,
        // @strip:tenant:start
        ...tenantState,
        // @strip:tenant:end
        // @strip:rbac:start
        ...rbacState,
        // @strip:rbac:end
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
