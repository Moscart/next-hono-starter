import { z } from "zod";

export const updateProfileSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Name is required")
    .max(100, "Name must be 100 characters or fewer"),
  image: z
    .union([
      z.string().trim().url("Must be a valid URL"),
      z.literal(""),
      z.null(),
    ])
    .optional(),
});

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
