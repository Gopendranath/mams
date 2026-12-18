import { metric } from "@/lib/api";
import { systemClock } from "@/lib/clock";
import { apiRoute } from "@/lib/http";
import { parseBody } from "@/lib/validation";
import { withTransaction } from "@/server/db/tx";
import { getExpectedAssignedTotals } from "@/server/modules/assignments/service";
import { auditService } from "@/server/modules/audit/audit.service";
import {
  createLocalAuthPort,
  requestAuditContext,
} from "@/server/modules/inventory/ports";
import { reconciliationSchema } from "@/server/modules/inventory/schema";
import { createInventoryService } from "@/server/modules/inventory/service";

export const POST = apiRoute(async (req, ctx) => {
  const auth = createLocalAuthPort();
  const authCtx = await auth.requireAuth(req, ctx.requestId);
  auth.requirePermission(authCtx, "inventory:reconcile");
  const body = await parseBody(req, reconciliationSchema);

  const service = createInventoryService({
    clock: systemClock,
    audit: auditService,
    auditContext: requestAuditContext(authCtx.user.id, ctx.requestId, req),
  });

  const report = withTransaction((tx) =>
    service.reconcile(tx, {
      repair: body.repair,
      trigger: "MANUAL",
      // 07's outstanding totals are the expected assigned snapshot; the app
      // layer composes both modules so inventory never imports assignments.
      expectedAssigned: getExpectedAssignedTotals(tx),
    }),
  );
  return metric(report);
});
