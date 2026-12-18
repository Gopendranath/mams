import { apiRoute } from "@/lib/http";
import { parseBody, parseParams } from "@/lib/validation";
import { requirePermission } from "@/server/authorization/guards";
import { idempotent } from "@/server/modules/platform/idempotency/service";
import {
  getTransferService,
  transferContextFrom,
} from "@/server/modules/transfers";
import {
  receiveTransferSchema,
  transferIdParamsSchema,
} from "@/server/modules/transfers/schema";
import { requireAuth } from "@/server/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Stock-affecting: requires `Idempotency-Key`; destination scope. */
export const POST = apiRoute<{ id: string }>(async (req, ctx, params) => {
  const authCtx = await requireAuth(req, ctx.requestId);
  requirePermission(authCtx, "transfer:receive");
  const { id } = parseParams(params, transferIdParamsSchema);
  const input = await parseBody(req, receiveTransferSchema);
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
      body: getTransferService().receive(tx, id, input, transferCtx),
    }),
  );
});
