import { getEnv } from "@/config/env";

export type OAuthProviderId = "google" | "github";

export interface OAuthProviderCredentials {
  clientId: string;
  clientSecret: string;
}

export interface OAuthProviderPublicInfo {
  id: OAuthProviderId;
  name: string;
}

export interface AuthProvidersConfig {
  emailPassword: true;
  google: OAuthProviderCredentials | null;
  github: OAuthProviderCredentials | null;
  oauth: OAuthProviderPublicInfo[];
}

export interface AuthProvidersEnvInput {
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
}

function readPair(
  clientId?: string,
  clientSecret?: string,
): OAuthProviderCredentials | null {
  const id = clientId?.trim();
  const secret = clientSecret?.trim();
  if (!id || !secret) {
    return null;
  }
  return { clientId: id, clientSecret: secret };
}

/**
 * Builds the auth provider registry from env vars.
 * OAuth providers are enabled only when both clientId and clientSecret are non-empty.
 */
export function getAuthProvidersConfig(
  env?: AuthProvidersEnvInput,
): AuthProvidersConfig {
  const source = env ?? getEnv();
  const google = readPair(source.GOOGLE_CLIENT_ID, source.GOOGLE_CLIENT_SECRET);
  const github = readPair(source.GITHUB_CLIENT_ID, source.GITHUB_CLIENT_SECRET);

  const oauth: OAuthProviderPublicInfo[] = [];
  if (google) {
    oauth.push({ id: "google", name: "Google" });
  }
  if (github) {
    oauth.push({ id: "github", name: "GitHub" });
  }

  return {
    emailPassword: true,
    google,
    github,
    oauth,
  };
}
