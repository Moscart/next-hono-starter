import { Hono } from "hono";
import { handleAppError } from "@/server/errors";
import { authRoutes } from "@/server/modules/auth/auth.routes";
import { healthRoutes } from "@/server/modules/health/health.routes";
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
  // Task 6 mounts .route("/tenants", tenantRoutes) here.
  // @strip:tenant:end
  // @strip:rbac:start
  // Task 5 mounts .route("/rbac", rbacRoutes) here.
  // @strip:rbac:end
  .route("/health", healthRoutes);

export type AppType = typeof app;
