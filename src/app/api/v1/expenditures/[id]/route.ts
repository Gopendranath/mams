import { resource } from "@/lib/api";
import { apiRoute } from "@/lib/http";
import { parseParams } from "@/lib/validation";
import { requirePermission } from "@/server/authorization/guards";
import { expenditureIdParamsSchema } from "@/server/modules/expenditures/schema";
import { getExpenditureService } from "@/server/modules/expenditures/service";
import { requireAuth } from "@/server/session";

export const GET = apiRoute<{ id: string }>(async (req, ctx, params) => {
  const authCtx = await requireAuth(req, ctx.requestId);
  requirePermission(authCtx, "expenditure:read");
  const { id } = parseParams(params, expenditureIdParamsSchema);
  return resource(await getExpenditureService().getById(authCtx, id));
});
