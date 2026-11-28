export interface FeaturesConfig {
  rbacEnabled: boolean;
}

export function getFeatures(): FeaturesConfig {
  const raw = process.env.RBAC_ENABLED?.trim();
  if (raw !== undefined && raw !== "" && raw !== "true" && raw !== "false") {
    throw new Error(
      'Invalid environment configuration: RBAC_ENABLED must be "true" or "false"',
    );
  }

  return {
    rbacEnabled: raw !== "false",
  };
}

export const features = {
  get rbacEnabled(): boolean {
    return getFeatures().rbacEnabled;
  },
};
