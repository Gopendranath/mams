import { resource } from "@/lib/api";
import { apiRoute } from "@/lib/http";
import { parseParams } from "@/lib/validation";
import { requirePermission } from "@/server/authorization/guards";
import { assignmentIdParamsSchema } from "@/server/modules/assignments/schema";
import { getAssignmentService } from "@/server/modules/assignments/service";
import { requireAuth } from "@/server/session";

export const GET = apiRoute<{ id: string }>(async (req, ctx, params) => {
  const authCtx = await requireAuth(req, ctx.requestId);
  requirePermission(authCtx, "assignment:read");
  const { id } = parseParams(params, assignmentIdParamsSchema);
  return resource(await getAssignmentService().getById(authCtx, id));
});
