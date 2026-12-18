import { z } from "zod";
import { pageQuerySchema } from "@/lib/pagination";
import { businessDateSchema, idSchema } from "@/lib/validation";

/**
 * Strict request schemas for the purchases routes (LLD 05 §7). Unknown fields
 * are rejected everywhere. Shape validation runs before any transaction
 * opens; catalog-dependent checks (tracking mode, active flags) live in the
 * service because they need the database.
 */

/** The process runs TZ=UTC (LLD 01), so the ISO date is the UTC day. */
export const utcToday = (): string => new Date().toISOString().slice(0, 10);

export const SERIAL_NUMBER_MAX = 64;
export const SERIALS_PER_LINE_MAX = 500;
export const QUANTITY_PER_LINE_MAX = 1_000_000;
export const LINES_PER_PURCHASE_MAX = 100;

export const purchaseLineSchema = z
  .strictObject({
    equipmentTypeId: idSchema,
    quantity: z.number().int().positive().max(QUANTITY_PER_LINE_MAX).optional(),
    assetSerialNumbers: z
      .array(z.string().trim().min(1).max(SERIAL_NUMBER_MAX))
      .min(1)
      .max(SERIALS_PER_LINE_MAX)
      .optional(),
  })
  .superRefine((line, ctx) => {
    if (
      (line.quantity === undefined) ===
      (line.assetSerialNumbers === undefined)
    ) {
      ctx.addIssue({
        code: "custom",
        message: "Exactly one of quantity or assetSerialNumbers is required.",
      });
      return;
    }
    if (
      line.assetSerialNumbers &&
      new Set(line.assetSerialNumbers).size !== line.assetSerialNumbers.length
    ) {
      ctx.addIssue({
        code: "custom",
        message: "Duplicate serial numbers in line.",
        path: ["assetSerialNumbers"],
      });
    }
  });

export const createPurchaseSchema = z
  .strictObject({
    baseId: idSchema,
    purchaseDate: businessDateSchema.refine((day) => day <= utcToday(), {
      message: "purchaseDate must not be in the future.",
    }),
    reference: z.string().trim().min(1).max(200).optional(),
    items: z.array(purchaseLineSchema).min(1).max(LINES_PER_PURCHASE_MAX),
  })
  .superRefine((body, ctx) => {
    const seen = new Set<string>();
    body.items.forEach((line, index) => {
      if (seen.has(line.equipmentTypeId)) {
        ctx.addIssue({
          code: "custom",
          message: "Duplicate equipment type line.",
          path: ["items", index, "equipmentTypeId"],
        });
      }
      seen.add(line.equipmentTypeId);
    });
  });

export type CreatePurchaseRequest = z.output<typeof createPurchaseSchema>;

export const purchaseSortFields = ["purchaseDate", "recordedAt"] as const;

export const purchasesQuerySchema = z
  .strictObject({
    ...pageQuerySchema.shape,
    from: businessDateSchema.optional(),
    to: businessDateSchema.optional(),
    baseId: idSchema.optional(),
    equipmentTypeId: idSchema.optional(),
    q: z.string().trim().min(1).max(100).optional(),
    sort: z.enum(purchaseSortFields).default("purchaseDate"),
    order: z.enum(["asc", "desc"]).default("desc"),
  })
  .refine((value) => !value.from || !value.to || value.from < value.to, {
    message: "from must be earlier than to",
    path: ["to"],
  });

export type PurchasesQuery = z.output<typeof purchasesQuerySchema>;

/**
 * Path ids are opaque text: an unknown id is a `404 NOT_FOUND`, never a
 * shape error (LLD 05 §7.3 lists no `400` for detail reads).
 */
export const purchaseIdParamsSchema = z.strictObject({
  id: z.string().min(1).max(128),
});

export type PurchaseIdParams = z.output<typeof purchaseIdParamsSchema>;
