import { z } from "zod";
import { dateRangeSchema } from "@/lib/filters";
import { pageQuerySchema } from "@/lib/pagination";
import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES } from "./audit.types";

const dateRange = dateRangeSchema();

/**
 * Strict `GET /api/v1/audit-logs` query (LLD 09 §7.1). Unknown parameters are
 * rejected; `to` is exclusive and must be after `from` when both are present.
 */
export const auditQuerySchema = z
  .strictObject({
    ...pageQuerySchema.shape,
    entityType: z.enum(AUDIT_ENTITY_TYPES).optional(),
    entityId: z.string().min(1).max(128).optional(),
    actorId: z.string().min(1).max(128).optional(),
    baseId: z.string().min(1).max(128).optional(),
    action: z.enum(AUDIT_ACTIONS).optional(),
    ...dateRange.shape,
    order: z.enum(["asc", "desc"]).default("desc"),
  })
  .refine((value) => !value.from || !value.to || value.from < value.to, {
    message: "from must be earlier than to",
    path: ["to"],
  });

export type AuditQueryParams = z.output<typeof auditQuerySchema>;
