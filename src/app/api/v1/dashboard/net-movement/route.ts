import { metric } from "@/lib/api";
import { systemClock } from "@/lib/clock";
import { apiRoute } from "@/lib/http";
import { parseQuery } from "@/lib/validation";
import {
  requireBaseScope,
  requirePermission,
} from "@/server/authorization/guards";
import { requireAuth } from "@/server/session";
import { auditService } from "@/server/modules/audit/audit.service";
import { getAssignmentService } from "@/server/modules/assignments/service";
import { createInventoryService } from "@/server/modules/inventory/service";
import { dashboardQuerySchema } from "@/server/modules/dashboard/schema";
import {
  createDashboardService,
  resolveDashboardScope,
} from "@/server/modules/dashboard/service";

export const GET = apiRoute(async (req, ctx) => {
  const authCtx = await requireAuth(req, ctx.requestId);
  requirePermission(authCtx, "dashboard:read");

  const query = parseQuery(req.nextUrl, dashboardQuerySchema);
  if (query.baseId) requireBaseScope(authCtx, query.baseId);

  const service = createDashboardService({
    clock: systemClock,
    assignment: getAssignmentService(),
    inventory: createInventoryService({
      clock: systemClock,
      audit: auditService,
    }),
  });

  const response = service.getNetMovement(
    query,
    resolveDashboardScope(authCtx, query.baseId),
  );
  return metric(response.data, response.meta);
});
