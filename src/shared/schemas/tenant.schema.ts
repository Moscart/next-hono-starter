import { z } from "zod";

const tenantSlugSchema = z
  .string()
  .trim()
  .min(2, "Slug must be at least 2 characters")
  .max(60, "Slug must be 60 characters or fewer")
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    "Slug may only contain lowercase letters, numbers, and hyphens",
  );

export const createTenantSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Workspace name must be at least 2 characters")
    .max(80, "Workspace name must be 80 characters or fewer"),
  slug: tenantSlugSchema.optional(),
});

export type CreateTenantInput = z.infer<typeof createTenantSchema>;

export const updateTenantSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Workspace name must be at least 2 characters")
    .max(80, "Workspace name must be 80 characters or fewer"),
});

export type UpdateTenantInput = z.infer<typeof updateTenantSchema>;

export const setActiveTenantSchema = z.object({
  tenantId: z.string().trim().min(1, "Tenant ID is required"),
});

export type SetActiveTenantInput = z.infer<typeof setActiveTenantSchema>;

export const createInvitationSchema = z.object({
  email: z.string().trim().email("Valid email is required").toLowerCase(),
  // @strip:rbac:start
  rbacRoleId: z.string().trim().min(1).optional(),
  // @strip:rbac:fallback
  // memberRole: z.enum(["admin", "member"]).default("member"),
  // @strip:rbac:end
});

export type CreateInvitationInput = z.infer<typeof createInvitationSchema>;

// @strip:rbac:start
// @strip:rbac:fallback
// export const updateMemberRoleSchema = z.object({
//   role: z.enum(["admin", "member"]),
// });
//
// export type UpdateMemberRoleInput = z.infer<typeof updateMemberRoleSchema>;
// @strip:rbac:end
