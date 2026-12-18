import { apiRoute } from "@/lib/http";
import { parseBody, parseParams } from "@/lib/validation";
import { requirePermission } from "@/server/authorization/guards";
import { idempotent } from "@/server/modules/platform/idempotency/service";
import {
  getTransferService,
  transferContextFrom,
} from "@/server/modules/transfers";
import {
  reverseTransferSchema,
  transferIdParamsSchema,
} from "@/server/modules/transfers/schema";
import { requireAuth } from "@/server/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Compensating stock effect: requires `Idempotency-Key`. The permission only
 * Admin has, and the service re-checks the role.
 */
export const POST = apiRoute<{ id: string }>(async (req, ctx, params) => {
  const authCtx = await requireAuth(req, ctx.requestId);
  requirePermission(authCtx, "transfer:reverse");
  const { id } = parseParams(params, transferIdParamsSchema);
  const input = await parseBody(req, reverseTransferSchema);
  const transferCtx = transferContextFrom(authCtx);

  return idempotent(
    req,
    {
      userId: authCtx.user.id,
      requestBody: input,
      requestId: ctx.requestId,
    },
    (tx) => ({
      status: 200,
      body: getTransferService().reverse(tx, id, input, transferCtx),
    }),
  );
});
