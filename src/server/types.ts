import type { AuthSession, AuthUser } from "@/shared/types/auth";
// @strip:tenant:start
import type { TenantMemberRole } from "@/db/schema/tenant.schema";

export interface TenantContext {
  id: string;
  name: string;
  slug: string;
  createdByUserId: string;
}

export interface MembershipContext {
  id: string;
  tenantId: string;
  userId: string;
  role: TenantMemberRole;
}
// @strip:tenant:end

export type AppEnv = {
  Variables: {
    user: AuthUser | null;
    session: AuthSession | null;
    // @strip:tenant:start
    tenant: TenantContext | null;
    membership: MembershipContext | null;
    // @strip:tenant:end
  };
};
