import { apiRoute } from "@/lib/http";
import { parseBody, parseParams } from "@/lib/validation";
import { requirePermission } from "@/server/authorization/guards";
import {
  assignmentIdParamsSchema,
  returnAssignmentSchema,
} from "@/server/modules/assignments/schema";
import { getAssignmentService } from "@/server/modules/assignments/service";
import {
  idempotent,
  requireIdempotencyKey,
} from "@/server/modules/platform/idempotency/service";
import { requireAuth } from "@/server/session";

export const POST = apiRoute<{ id: string }>(async (req, ctx, params) => {
  const authCtx = await requireAuth(req, ctx.requestId);
  requirePermission(authCtx, "assignment:return");
  const { id } = parseParams(params, assignmentIdParamsSchema);
  const body = await parseBody(req, returnAssignmentSchema);

  const service = getAssignmentService();
  // Out-of-scope and missing IDs are both 404 before idempotency applies.
  service.assertInScope(authCtx, id);
  const idempotencyKey = requireIdempotencyKey(req);

  return idempotent(
    req,
    { userId: authCtx.user.id, requestBody: body, requestId: ctx.requestId },
    (tx) => service.returnItems(tx, authCtx, id, body, { idempotencyKey }),
  );
});
