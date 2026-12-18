import { resource } from "@/lib/api";
import { apiRoute } from "@/lib/http";
import { parseBody, parseParams } from "@/lib/validation";
import { requirePermission } from "@/server/authorization/guards";
import { withTransaction } from "@/server/db/tx";
import {
  getTransferService,
  transferContextFrom,
} from "@/server/modules/transfers";
import {
  cancelTransferSchema,
  transferIdParamsSchema,
} from "@/server/modules/transfers/schema";
import { requireAuth } from "@/server/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** No stock effect, so no idempotency key is required (LLD 06 §7). */
export const POST = apiRoute<{ id: string }>(async (req, ctx, params) => {
  const authCtx = await requireAuth(req, ctx.requestId);
  requirePermission(authCtx, "transfer:cancel");
  const { id } = parseParams(params, transferIdParamsSchema);
  const input = await parseBody(req, cancelTransferSchema);
  const transferCtx = transferContextFrom(authCtx);

  const dto = withTransaction((tx) =>
    getTransferService().cancel(tx, id, input, transferCtx),
  );
  return resource(dto);
});
