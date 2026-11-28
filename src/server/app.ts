import { Hono } from "hono";
import { handleAppError } from "@/server/errors";
import { authRoutes } from "@/server/modules/auth/auth.routes";
import { healthRoutes } from "@/server/modules/health/health.routes";
// @strip:tenant:start
import { tenantRoutes } from "@/server/modules/tenant/tenant.routes";
// @strip:tenant:end
// @strip:rbac:start
import { rbacRoutes } from "@/server/modules/rbac/rbac.routes";
// @strip:rbac:end
import type { AppEnv } from "@/server/types";

export const app = new Hono<AppEnv>()
  .basePath("/api")
  .onError(handleAppError)
  .notFound((c) =>
    c.json(
      {
        error: {
          code: "NOT_FOUND",
          message: "Route not found",
        },
      },
      404,
    ),
  )
  .route("/", authRoutes)
  // @strip:tenant:start
  .route("/tenants", tenantRoutes)
  // @strip:tenant:end
  // @strip:rbac:start
  .route("/rbac", rbacRoutes)
  // @strip:rbac:end
  .route("/health", healthRoutes);

export type AppType = typeof app;
