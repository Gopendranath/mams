import { collection } from "@/lib/api";
import { apiRoute } from "@/lib/http";
import { parseBody, parseQuery } from "@/lib/validation";
import {
  requireBaseScope,
  requirePermission,
} from "@/server/authorization/guards";
import { getAssignmentService } from "@/server/modules/assignments/service";
import {
  assignmentListQuerySchema,
  createAssignmentSchema,
} from "@/server/modules/assignments/schema";
import {
  idempotent,
  requireIdempotencyKey,
} from "@/server/modules/platform/idempotency/service";
import { requireAuth } from "@/server/session";

export const GET = apiRoute(async (req, ctx) => {
  const authCtx = await requireAuth(req, ctx.requestId);
  requirePermission(authCtx, "assignment:read");
  const query = parseQuery(req.nextUrl, assignmentListQuerySchema);
  if (query.baseId !== undefined) {
    requireBaseScope(authCtx, query.baseId);
  }
  const page = await getAssignmentService().list(authCtx, query);
  return collection(page.items, page.meta);
});

export const POST = apiRoute(async (req, ctx) => {
  const authCtx = await requireAuth(req, ctx.requestId);
  requirePermission(authCtx, "assignment:create");
  const body = await parseBody(req, createAssignmentSchema);
  requireBaseScope(authCtx, body.baseId);
  const idempotencyKey = requireIdempotencyKey(req);

  return idempotent(
    req,
    { userId: authCtx.user.id, requestBody: body, requestId: ctx.requestId },
    (tx) =>
      getAssignmentService().create(tx, authCtx, body, { idempotencyKey }),
  );
});
