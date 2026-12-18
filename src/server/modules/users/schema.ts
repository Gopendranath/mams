import { z } from "zod";
import { pageQuerySchema } from "@/lib/pagination";
import type { Role } from "@/lib/roles";
import { idSchema } from "@/lib/validation";

export const ROLE_VALUES = [
  "ADMIN",
  "BASE_COMMANDER",
  "LOGISTICS_OFFICER",
] as const satisfies readonly Role[];

export const roleSchema = z.enum(ROLE_VALUES);

/** Better Auth user IDs are opaque (32-char random by default), not UUIDv7. */
export const userIdSchema = z.string().trim().min(1).max(128);

export const userIdParamsSchema = z.strictObject({ id: userIdSchema });

const baseIdsSchema = z
  .array(idSchema)
  .max(200)
  .refine(
    (ids) => new Set(ids).size === ids.length,
    "Duplicate base IDs are not allowed.",
  );

export const createUserSchema = z.strictObject({
  name: z.string().trim().min(1).max(100),
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(12).max(128),
  role: roleSchema.default("LOGISTICS_OFFICER"),
  baseIds: baseIdsSchema.default([]),
});

export const updateUserSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(100).optional(),
    role: roleSchema.optional(),
    isActive: z.boolean().optional(),
  })
  .refine(
    (value) => Object.keys(value).length > 0,
    "At least one field is required.",
  );

export const replaceBaseAccessSchema = z.strictObject({
  baseIds: baseIdsSchema,
});

export const listUsersQuerySchema = z.strictObject({
  ...pageQuerySchema.shape,
  q: z.string().trim().min(1).max(200).optional(),
  role: roleSchema.optional(),
  isActive: z
    .enum(["true", "false"])
    .transform((value) => value === "true")
    .optional(),
  sort: z.enum(["name", "email", "role", "createdAt"]).default("name"),
  order: z.enum(["asc", "desc"]).default("asc"),
});
