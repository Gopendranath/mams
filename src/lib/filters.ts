import { z } from "zod";
import { businessDateSchema, idSchema } from "./validation";

/**
 * Half-open `[from, to)` business-date range. When both bounds are present,
 * `from` must be strictly earlier than `to`.
 */
export function dateRangeSchema() {
  return z
    .strictObject({
      from: businessDateSchema.optional(),
      to: businessDateSchema.optional(),
    })
    .refine((value) => !value.from || !value.to || value.from < value.to, {
      message: "from must be earlier than to",
      path: ["to"],
    });
}

/**
 * Whitelisted sort field plus direction. The first field is the default sort,
 * ascending by default.
 */
export function sortSchema<F extends string>(fields: readonly F[]) {
  if (fields.length === 0) {
    throw new Error("sortSchema requires at least one sortable field");
  }
  const whitelist = fields as unknown as [F, ...F[]];
  return z.strictObject({
    sort: z.enum(whitelist).default(fields[0] as F),
    order: z.enum(["asc", "desc"]).default("asc"),
  });
}

/** Common list filters. Unknown parameters are rejected by the strict object. */
export function baseFilterSchema() {
  return z.strictObject({
    baseId: idSchema.optional(),
    equipmentTypeId: idSchema.optional(),
    status: z.string().min(1).max(64).optional(),
    q: z.string().trim().min(1).max(200).optional(),
  });
}
