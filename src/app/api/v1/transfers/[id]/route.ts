import { resource } from "@/lib/api";
import { apiRoute } from "@/lib/http";
import { parseBody, parseParams } from "@/lib/validation";
import { requirePermission } from "@/server/authorization/guards";
import { withReadTransaction, withTransaction } from "@/server/db/tx";
import {
  getTransferService,
  transferContextFrom,
} from "@/server/modules/transfers";
import {
  transferIdParamsSchema,
  updateTransferSchema,
} from "@/server/modules/transfers/schema";
import { requireAuth } from "@/server/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = apiRoute<{ id: string }>(async (req, ctx, params) => {
  const authCtx = await requireAuth(req, ctx.requestId);
  requirePermission(authCtx, "transfer:read");
  const { id } = parseParams(params, transferIdParamsSchema);

  const dto = withReadTransaction((tx) =>
    getTransferService().get(tx, id, transferContextFrom(authCtx)),
  );
  return resource(dto);
});

export const PATCH = apiRoute<{ id: string }>(async (req, ctx, params) => {
  const authCtx = await requireAuth(req, ctx.requestId);
  requirePermission(authCtx, "transfer:update");
  const { id } = parseParams(params, transferIdParamsSchema);
  const input = await parseBody(req, updateTransferSchema);

  const dto = withTransaction((tx) =>
    getTransferService().updateDraft(
      tx,
      id,
      input,
      transferContextFrom(authCtx),
    ),
  );
  return resource(dto);
});
