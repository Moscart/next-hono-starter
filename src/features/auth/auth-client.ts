"use client";

import { createAuthClient } from "better-auth/react";

/**
 * Browser Better Auth client targeting the Hono `/api/auth/*` endpoints on the active origin.
 */
export const authClient = createAuthClient({
  basePath: "/api/auth",
});
