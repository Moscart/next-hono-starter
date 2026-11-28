import { z } from "zod";

const emptyToUndefined = (val: string | undefined): string | undefined => {
  const trimmed = val?.trim();
  return trimmed ? trimmed : undefined;
};

const optionalString = z.string().optional().transform(emptyToUndefined);

const optionalUrlWithDefault = (fallback: string) =>
  z
    .string()
    .optional()
    .transform((val) => emptyToUndefined(val) ?? fallback)
    .pipe(z.string().url());

function createEnvSchema(isBuildPhase: boolean) {
  const requiredInRuntime = isBuildPhase
    ? z.string().optional().transform(emptyToUndefined)
    : z
        .string()
        .trim()
        .min(1, "Required environment variable is missing or empty");

  return z.object({
    NODE_ENV: z
      .enum(["development", "test", "production"])
      .optional()
      .transform((val) => val ?? "development"),
    DATABASE_URL: requiredInRuntime,
    BETTER_AUTH_SECRET: requiredInRuntime,
    BETTER_AUTH_URL: optionalUrlWithDefault("http://localhost:3000"),
    NEXT_PUBLIC_APP_URL: optionalUrlWithDefault("http://localhost:3000"),
    GOOGLE_CLIENT_ID: optionalString,
    GOOGLE_CLIENT_SECRET: optionalString,
    GITHUB_CLIENT_ID: optionalString,
    GITHUB_CLIENT_SECRET: optionalString,
    // @strip:rbac:start
    RBAC_ENABLED: z
      .string()
      .optional()
      .transform(emptyToUndefined)
      .refine((val) => val === undefined || val === "true" || val === "false", {
        message: 'RBAC_ENABLED must be "true" or "false"',
      })
      .transform((val) => val !== "false"),
    // @strip:rbac:end
  });
}

export type Env = z.infer<ReturnType<typeof createEnvSchema>>;

export function isBuildTimeEnv(
  raw: Record<string, string | undefined> = process.env,
): boolean {
  return (
    raw.NEXT_PHASE === "phase-production-build" ||
    raw.SKIP_ENV_VALIDATION === "1"
  );
}

/**
 * Validates environment variables lazily.
 * Skips strict checks for runtime secrets during Next.js production builds
 * or when SKIP_ENV_VALIDATION=1 is set.
 */
export function parseEnv(
  raw: Record<string, string | undefined> = process.env,
): Env {
  const schema = createEnvSchema(isBuildTimeEnv(raw));
  const parsed = schema.safeParse(raw);

  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "env"}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid environment configuration: ${details}`);
  }

  return parsed.data;
}

export function getEnv(): Env {
  return parseEnv(process.env);
}
