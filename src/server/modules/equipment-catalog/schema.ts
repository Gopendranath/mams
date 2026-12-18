import { z } from "zod";
import { pageQuerySchema } from "@/lib/pagination";
import { equipmentCategories, trackingModes } from "@/server/db/schema";
import { idSchema } from "@/lib/validation";

/**
 * Equipment-type request schemas (LLD 03 §7.1). `strictObject` rejects
 * unknown fields, so `isActive` fails on create and `trackingMode` fails on
 * update (DR-3).
 */

export const categorySchema = z.enum(equipmentCategories);
export const trackingModeSchema = z.enum(trackingModes);

export const unitOfMeasureSchema = z
  .string()
  .trim()
  .toUpperCase()
  .pipe(z.string().regex(/^[A-Z][A-Z0-9_]{0,15}$/));

export const equipmentTypeCreateSchema = z.strictObject({
  name: z.string().trim().min(2).max(80),
  category: categorySchema,
  trackingMode: trackingModeSchema,
  unitOfMeasure: unitOfMeasureSchema,
});

export const equipmentTypeUpdateSchema = z
  .strictObject({
    name: z.string().trim().min(2).max(80).optional(),
    category: categorySchema.optional(),
    unitOfMeasure: unitOfMeasureSchema.optional(),
    isActive: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one field is required",
  });

export const equipmentTypeIdParamsSchema = z.strictObject({ id: idSchema });

export const equipmentTypeListQuerySchema = z.strictObject({
  ...pageQuerySchema.shape,
  q: z.string().trim().min(1).max(100).optional(),
  // Accepts the raw query string and the already-normalized boolean, so the
  // page and the service can both parse the same input safely.
  isActive: z
    .union([z.enum(["true", "false"]), z.boolean()])
    .transform((value) => value === true || value === "true")
    .optional(),
  category: categorySchema.optional(),
  trackingMode: trackingModeSchema.optional(),
  sortBy: z.enum(["name", "category", "createdAt"]).default("name"),
  sortDir: z.enum(["asc", "desc"]).default("asc"),
});
