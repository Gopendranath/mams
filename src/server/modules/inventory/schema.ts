import { z } from "zod";
import { pageQuerySchema } from "@/lib/pagination";
import { businessDateSchema, idSchema } from "@/lib/validation";

/**
 * Strict request schemas for the inventory routes (LLD 04 §7).
 * Unknown fields are rejected by every schema.
 */

const dateRange = {
  from: businessDateSchema.optional(),
  to: businessDateSchema.optional(),
};

function assertOrderedRange(value: { from?: string; to?: string }): boolean {
  return !value.from || !value.to || value.from < value.to;
}

export const balancesQuerySchema = z.strictObject({
  ...pageQuerySchema.shape,
  baseId: idSchema.optional(),
  equipmentTypeId: idSchema.optional(),
  includeZero: z.stringbool().default(false),
});

export type BalancesQuery = z.output<typeof balancesQuerySchema>;

export const ledgerQuerySchema = z
  .strictObject({
    ...pageQuerySchema.shape,
    ...dateRange,
    baseId: idSchema.optional(),
    equipmentTypeId: idSchema.optional(),
    kind: z
      .enum([
        "PURCHASE",
        "TRANSFER_OUT",
        "TRANSFER_IN",
        "EXPENDITURE",
        "ADJUSTMENT",
      ])
      .optional(),
    assetId: idSchema.optional(),
    sort: z.enum(["occurredAt", "recordedAt"]).default("recordedAt"),
    order: z.enum(["asc", "desc"]).default("desc"),
  })
  .refine(assertOrderedRange, {
    message: "from must be earlier than to",
    path: ["to"],
  });

export type LedgerQuery = z.output<typeof ledgerQuerySchema>;

export const adjustmentCreateSchema = z.strictObject({
  baseId: idSchema,
  equipmentTypeId: idSchema,
  quantityDelta: z
    .number()
    .int()
    .refine((value) => value !== 0, "must be non-zero"),
  reason: z.string().trim().min(5).max(500),
  occurredAt: businessDateSchema.optional(),
  assetId: idSchema.optional(),
});

export type AdjustmentCreateInput = z.output<typeof adjustmentCreateSchema>;

export const reconciliationSchema = z.strictObject({
  repair: z.boolean().default(false),
});

export type ReconciliationRequest = z.output<typeof reconciliationSchema>;
