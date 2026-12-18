import { z } from "zod";
import { pageQuerySchema } from "@/lib/pagination";
import { businessDateSchema, idSchema } from "@/lib/validation";

/**
 * Strict request schemas for the assignment routes (LLD 07 §7).
 * Unknown fields are rejected; quantities are bounded positive integers.
 */

const MAX_LINE_QUANTITY = 1_000_000;
const MAX_LINES = 100;
const MAX_ASSETS_PER_LINE = 100;

const assigneeSchema = z.strictObject({
  name: z.string().trim().min(1).max(200),
  serviceNumber: z.string().trim().min(1).max(64),
  rank: z.string().trim().min(1).max(64),
  unit: z.string().trim().min(1).max(120),
});

const quantityItemSchema = z.strictObject({
  equipmentTypeId: idSchema,
  quantity: z.number().int().positive().max(MAX_LINE_QUANTITY),
});

const serializedItemSchema = z.strictObject({
  equipmentTypeId: idSchema,
  assetIds: z
    .array(idSchema)
    .min(1)
    .max(MAX_ASSETS_PER_LINE)
    .refine(
      (ids) => new Set(ids).size === ids.length,
      "Duplicate asset IDs are not allowed.",
    ),
});

export const assignmentItemInputSchema = z.union([
  quantityItemSchema,
  serializedItemSchema,
]);

export const createAssignmentSchema = z.strictObject({
  baseId: idSchema,
  assignee: assigneeSchema,
  assignedAt: businessDateSchema,
  notes: z.string().trim().max(1000).optional(),
  items: z.array(assignmentItemInputSchema).min(1).max(MAX_LINES),
});

export type CreateAssignmentBody = z.output<typeof createAssignmentSchema>;

const returnLineSchema = z.strictObject({
  assignmentItemId: idSchema,
  quantity: z.number().int().positive().max(MAX_LINE_QUANTITY),
});

export const returnAssignmentSchema = z.strictObject({
  returnedAt: z.iso
    .datetime({ offset: true })
    .transform((value) => new Date(value).toISOString())
    .optional(),
  notes: z.string().trim().max(500).optional(),
  items: z
    .array(returnLineSchema)
    .min(1)
    .max(MAX_LINES)
    .refine(
      (items) =>
        new Set(items.map((item) => item.assignmentItemId)).size ===
        items.length,
      "Each assignment item may appear only once.",
    ),
});

export type ReturnAssignmentBody = z.output<typeof returnAssignmentSchema>;

function assertOrderedRange(value: { from?: string; to?: string }): boolean {
  return !value.from || !value.to || value.from < value.to;
}

export const assignmentListQuerySchema = z
  .strictObject({
    ...pageQuerySchema.shape,
    baseId: idSchema.optional(),
    status: z.enum(["OPEN", "PARTIALLY_RETURNED", "RETURNED"]).optional(),
    from: businessDateSchema.optional(),
    to: businessDateSchema.optional(),
    q: z.string().trim().min(1).max(200).optional(),
    sort: z
      .enum(["assigned_at", "created_at", "status"])
      .default("assigned_at"),
    order: z.enum(["asc", "desc"]).default("desc"),
  })
  .refine(assertOrderedRange, {
    message: "from must be earlier than to",
    path: ["to"],
  });

export type AssignmentListQueryParams = z.output<
  typeof assignmentListQuerySchema
>;

export const assignmentIdParamsSchema = z.strictObject({ id: idSchema });
