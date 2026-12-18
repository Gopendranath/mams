import { z } from "zod";
import { businessDateSchema, idSchema } from "@/lib/validation";

/**
 * Shared query parameters for both dashboard routes (LLD 08 §7.1).
 *
 * Semantics match `dateRangeSchema()` from `@/lib/filters`, but the object is
 * built in one piece: `dateRangeSchema().and(...)` would intersect two strict
 * objects, so each side would reject the other side's keys.
 */
export const dashboardQuerySchema = z
  .strictObject({
    from: businessDateSchema.optional(),
    to: businessDateSchema.optional(),
    baseId: idSchema.optional(),
    equipmentTypeId: idSchema.optional(),
  })
  .refine((value) => !value.from || !value.to || value.from < value.to, {
    message: "from must be earlier than to",
    path: ["to"],
  });

export type DashboardQueryInput = z.output<typeof dashboardQuerySchema>;
