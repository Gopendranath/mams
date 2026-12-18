import { z } from "zod";
import { pageQuerySchema } from "@/lib/pagination";
import { businessDateSchema, idSchema } from "@/lib/validation";

/**
 * Strict request schemas for the expenditure routes (LLD 07 §7).
 * Unknown fields are rejected; quantities are bounded positive integers.
 */

const MAX_LINE_QUANTITY = 1_000_000;
const MAX_LINES = 100;

export const expenditureItemInputSchema = z.strictObject({
  equipmentTypeId: idSchema,
  quantity: z.number().int().positive().max(MAX_LINE_QUANTITY),
  assetId: idSchema.optional(),
  assignmentItemId: idSchema.optional(),
});

export const createExpenditureSchema = z.strictObject({
  baseId: idSchema,
  expendedAt: businessDateSchema,
  reason: z.string().trim().min(1).max(500),
  notes: z.string().trim().max(1000).optional(),
  items: z.array(expenditureItemInputSchema).min(1).max(MAX_LINES),
});

export type CreateExpenditureBody = z.output<typeof createExpenditureSchema>;

export const expenditureListQuerySchema = z
  .strictObject({
    ...pageQuerySchema.shape,
    baseId: idSchema.optional(),
    from: businessDateSchema.optional(),
    to: businessDateSchema.optional(),
    equipmentTypeId: idSchema.optional(),
    q: z.string().trim().min(1).max(200).optional(),
    sort: z.enum(["expended_at", "created_at"]).default("expended_at"),
    order: z.enum(["asc", "desc"]).default("desc"),
  })
  .refine((value) => !value.from || !value.to || value.from < value.to, {
    message: "from must be earlier than to",
    path: ["to"],
  });

export type ExpenditureListQueryParams = z.output<
  typeof expenditureListQuerySchema
>;

export const expenditureIdParamsSchema = z.strictObject({ id: idSchema });
