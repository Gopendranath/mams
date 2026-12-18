import { z } from "zod";
import { pageQuerySchema } from "@/lib/pagination";
import { businessDateSchema, idSchema } from "@/lib/validation";

/**
 * Strict request schemas for the transfers routes (LLD 06 §7). Unknown
 * fields are rejected everywhere; cross-field rules live in refinements so
 * the service can rely on the parsed shape and still re-check invariants.
 */

export const transferStatusSchema = z.enum([
  "DRAFT",
  "DISPATCHED",
  "RECEIVED",
  "CANCELLED",
  "REVERSED",
]);

/**
 * XOR by construction: the quantity branch rejects `assetIds` and the
 * serialized branch rejects `quantity` (strict objects). Which one is valid
 * for a line also depends on the equipment's tracking mode, checked by the
 * service against the catalog.
 */
export const transferItemInputSchema = z.union([
  z.strictObject({
    equipmentTypeId: idSchema,
    quantity: z.number().int().positive(),
  }),
  z.strictObject({
    equipmentTypeId: idSchema,
    assetIds: z.array(idSchema).min(1),
  }),
]);

function hasUniqueEquipmentTypes(
  items: ReadonlyArray<{ equipmentTypeId: string }>,
): boolean {
  const seen = new Set<string>();
  for (const item of items) {
    if (seen.has(item.equipmentTypeId)) return false;
    seen.add(item.equipmentTypeId);
  }
  return true;
}

export const createTransferSchema = z
  .strictObject({
    sourceBaseId: idSchema,
    destinationBaseId: idSchema,
    notes: z.string().trim().max(2000).optional(),
    items: z.array(transferItemInputSchema).min(1),
  })
  .refine((value) => value.sourceBaseId !== value.destinationBaseId, {
    message: "sourceBaseId and destinationBaseId must differ",
    path: ["destinationBaseId"],
  })
  .refine((value) => hasUniqueEquipmentTypes(value.items), {
    message: "items must not repeat an equipment type",
    path: ["items"],
  });

export type CreateTransferRequest = z.output<typeof createTransferSchema>;

export const updateTransferSchema = z
  .strictObject({
    version: z.number().int().min(1),
    destinationBaseId: idSchema.optional(),
    notes: z.string().trim().max(2000).nullable().optional(),
    items: z.array(transferItemInputSchema).min(1).optional(),
  })
  .refine(
    (value) =>
      value.destinationBaseId !== undefined ||
      value.notes !== undefined ||
      value.items !== undefined,
    {
      message: "at least one of destinationBaseId, notes or items is required",
    },
  )
  .refine((value) => hasUniqueEquipmentTypes(value.items ?? []), {
    message: "items must not repeat an equipment type",
    path: ["items"],
  });

export type UpdateTransferRequest = z.output<typeof updateTransferSchema>;

export const dispatchTransferSchema = z.strictObject({
  dispatchDate: businessDateSchema.optional(),
});

export type DispatchTransferRequest = z.output<typeof dispatchTransferSchema>;

export const receiveTransferSchema = z.strictObject({
  receiveDate: businessDateSchema.optional(),
});

export type ReceiveTransferRequest = z.output<typeof receiveTransferSchema>;

export const cancelTransferSchema = z.strictObject({
  reason: z.string().trim().min(1).max(500).optional(),
});

export type CancelTransferRequest = z.output<typeof cancelTransferSchema>;

export const reverseTransferSchema = z.strictObject({
  reason: z.string().trim().min(3).max(500),
});

export type ReverseTransferRequest = z.output<typeof reverseTransferSchema>;

export const transferIdParamsSchema = z.strictObject({ id: idSchema });

export const listTransfersQuerySchema = z
  .strictObject({
    ...pageQuerySchema.shape,
    status: transferStatusSchema.optional(),
    baseId: idSchema.optional(),
    equipmentTypeId: idSchema.optional(),
    direction: z.enum(["out", "in", "any"]).default("any"),
    from: businessDateSchema.optional(),
    to: businessDateSchema.optional(),
    dateField: z.enum(["created", "dispatched", "received"]).default("created"),
    sort: z
      .enum(["createdAt", "dispatchedAt", "receivedAt", "status"])
      .default("createdAt"),
    order: z.enum(["asc", "desc"]).default("desc"),
  })
  .refine((value) => !value.from || !value.to || value.from < value.to, {
    message: "from must be earlier than to",
    path: ["to"],
  });

export type ListTransfersQuery = z.output<typeof listTransfersQuerySchema>;
