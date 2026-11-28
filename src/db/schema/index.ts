import * as authSchema from "./auth.schema";
// @strip:tenant:start
import * as tenantSchema from "./tenant.schema";
// @strip:tenant:end
// @strip:rbac:start
import * as rbacSchema from "./rbac.schema";
// @strip:rbac:end

export * from "./auth.schema";
// @strip:tenant:start
export * from "./tenant.schema";
// @strip:tenant:end
// @strip:rbac:start
export * from "./rbac.schema";
// @strip:rbac:end

export const schema = {
  ...authSchema,
  // @strip:tenant:start
  ...tenantSchema,
  // @strip:tenant:end
  // @strip:rbac:start
  ...rbacSchema,
  // @strip:rbac:end
};

export type Schema = typeof schema;
