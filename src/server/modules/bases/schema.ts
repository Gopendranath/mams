import { z } from "zod";
import { pageQuerySchema } from "@/lib/pagination";
import { idSchema } from "@/lib/validation";

/**
 * Base request schemas (LLD 03 §7.1). `strictObject` rejects unknown fields,
 * so `isActive` fails on create and `code` fails on update.
 */

export const baseCodeSchema = z
  .string()
  .trim()
  .min(2)
  .max(16)
  .regex(
    /^[A-Za-z][A-Za-z0-9-]*$/,
    "Letters, digits and hyphens; must start with a letter",
  )
  .transform((value) => value.toUpperCase());

export const baseCreateSchema = z.strictObject({
  code: baseCodeSchema,
  name: z.string().trim().min(2).max(120),
});

export const baseUpdateSchema = z
  .strictObject({
    name: z.string().trim().min(2).max(120).optional(),
    isActive: z.boolean().optional(),
  })
  .refine((value) => value.name !== undefined || value.isActive !== undefined, {
    message: "At least one field is required",
  });

export const baseIdParamsSchema = z.strictObject({ id: idSchema });

export const baseListQuerySchema = z.strictObject({
  ...pageQuerySchema.shape,
  q: z.string().trim().min(1).max(100).optional(),
  // Accepts the raw query string and the already-normalized boolean, so the
  // page and the service can both parse the same input safely.
  isActive: z
    .union([z.enum(["true", "false"]), z.boolean()])
    .transform((value) => value === true || value === "true")
    .optional(),
  sortBy: z.enum(["name", "code", "createdAt"]).default("name"),
  sortDir: z.enum(["asc", "desc"]).default("asc"),
});
