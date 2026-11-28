import { z } from "zod";
import { isValidPermission } from "@/shared/permissions";

export const permissionSchema = z
  .string()
  .refine(isValidPermission, { message: "Invalid permission" });

export const createRoleSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Role name must be at least 2 characters")
    .max(50, "Role name must be 50 characters or fewer"),
  description: z
    .string()
    .trim()
    .max(255, "Description must be 255 characters or fewer")
    .optional(),
  permissions: z.array(permissionSchema).default([]),
});

export type CreateRoleInput = z.infer<typeof createRoleSchema>;

export const updateRoleSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Role name must be at least 2 characters")
    .max(50, "Role name must be 50 characters or fewer")
    .optional(),
  description: z
    .string()
    .trim()
    .max(255, "Description must be 255 characters or fewer")
    .nullable()
    .optional(),
  permissions: z.array(permissionSchema).optional(),
});

export type UpdateRoleInput = z.infer<typeof updateRoleSchema>;

export const assignUserRolesSchema = z.object({
  roleIds: z.array(z.string().trim().min(1, "Role ID cannot be empty")),
});

export type AssignUserRolesInput = z.infer<typeof assignUserRolesSchema>;
