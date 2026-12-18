import { collection } from "@/lib/api";
import { apiRoute } from "@/lib/http";
import { parseBody, parseQuery } from "@/lib/validation";
import {
  requireBaseScope,
  requirePermission,
} from "@/server/authorization/guards";
import {
  expenditureListQuerySchema,
  createExpenditureSchema,
} from "@/server/modules/expenditures/schema";
import { getExpenditureService } from "@/server/modules/expenditures/service";
import {
  idempotent,
  requireIdempotencyKey,
} from "@/server/modules/platform/idempotency/service";
import { requireAuth } from "@/server/session";

export const GET = apiRoute(async (req, ctx) => {
  const authCtx = await requireAuth(req, ctx.requestId);
  requirePermission(authCtx, "expenditure:read");
  const query = parseQuery(req.nextUrl, expenditureListQuerySchema);
  if (query.baseId !== undefined) {
    requireBaseScope(authCtx, query.baseId);
  }
  const page = await getExpenditureService().list(authCtx, query);
  return collection(page.items, page.meta);
});

export const POST = apiRoute(async (req, ctx) => {
  const authCtx = await requireAuth(req, ctx.requestId);
  requirePermission(authCtx, "expenditure:create");
  const body = await parseBody(req, createExpenditureSchema);
  requireBaseScope(authCtx, body.baseId);
  const idempotencyKey = requireIdempotencyKey(req);

  return idempotent(
    req,
    { userId: authCtx.user.id, requestBody: body, requestId: ctx.requestId },
    (tx) =>
      getExpenditureService().create(tx, authCtx, body, { idempotencyKey }),
  );
});
