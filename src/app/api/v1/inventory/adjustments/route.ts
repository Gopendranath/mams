import { systemClock } from "@/lib/clock";
import { InternalError } from "@/lib/errors";
import { apiRoute } from "@/lib/http";
import { parseBody } from "@/lib/validation";
import { idempotent } from "@/server/modules/platform/idempotency/service";
import { auditService } from "@/server/modules/audit/audit.service";
import {
  createLocalAuthPort,
  requestAuditContext,
} from "@/server/modules/inventory/ports";
import { getAdjustmentRow } from "@/server/modules/inventory/repository";
import { adjustmentCreateSchema } from "@/server/modules/inventory/schema";
import { createInventoryService } from "@/server/modules/inventory/service";

export const POST = apiRoute(async (req, ctx) => {
  const auth = createLocalAuthPort();
  const authCtx = await auth.requireAuth(req, ctx.requestId);
  auth.requirePermission(authCtx, "inventory:adjust");
  const body = await parseBody(req, adjustmentCreateSchema);
  auth.requireBaseScope(authCtx, body.baseId);

  const service = createInventoryService({
    clock: systemClock,
    audit: auditService,
    auditContext: requestAuditContext(authCtx.user.id, ctx.requestId, req),
  });

  return idempotent(
    req,
    {
      userId: authCtx.user.id,
      requestBody: body,
      requestId: ctx.requestId,
    },
    (tx) => {
      const result = service.postAdjustment(tx, {
        ...body,
        actorId: authCtx.user.id,
      });
      const row = getAdjustmentRow(tx, result.adjustmentId);
      if (!row) {
        throw new InternalError("Adjustment was not persisted.");
      }
      return {
        status: 201,
        body: {
          id: row.id,
          baseId: row.baseId,
          equipmentTypeId: row.equipmentTypeId,
          assetId: row.assetId,
          quantityDelta: row.quantityDelta,
          reason: row.reason,
          occurredAt: row.occurredAt,
          actorId: row.actorId,
          stockMovementId: result.movementId,
          createdAt: row.createdAt,
          balance: {
            onHandQty: result.balance.onHandQty,
            assignedQty: result.balance.assignedQty,
            availableQty: result.balance.availableQty,
          },
        },
      };
    },
  );
});
