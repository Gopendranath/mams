import { collection, resource } from "@/lib/api";
import { apiRoute } from "@/lib/http";
import { parseBody, parseQuery } from "@/lib/validation";
import { requirePermission } from "@/server/authorization/guards";
import { withReadTransaction, withTransaction } from "@/server/db/tx";
import {
  idempotent,
  toClientOperationId,
} from "@/server/modules/platform/idempotency/service";
import {
  getTransferService,
  transferContextFrom,
} from "@/server/modules/transfers";
import {
  createTransferSchema,
  listTransfersQuerySchema,
} from "@/server/modules/transfers/schema";
import { requireAuth } from "@/server/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = apiRoute(async (req, ctx) => {
  const authCtx = await requireAuth(req, ctx.requestId);
  requirePermission(authCtx, "transfer:read");
  const query = parseQuery(req.nextUrl, listTransfersQuerySchema);

  const result = withReadTransaction((tx) =>
    getTransferService().list(tx, query, transferContextFrom(authCtx)),
  );
  return collection(result.items, result.meta);
});

export const POST = apiRoute(async (req, ctx) => {
  const authCtx = await requireAuth(req, ctx.requestId);
  requirePermission(authCtx, "transfer:create");
  const input = await parseBody(req, createTransferSchema);
  const transferCtx = transferContextFrom(authCtx);
  const key = req.headers.get("idempotency-key");

  // Creation is idempotent only when a key is supplied; the raw key never
  // reaches the service, which persists the derived operation ID instead.
  if (key !== null) {
    return idempotent(
      req,
      {
        userId: authCtx.user.id,
        requestBody: input,
        requestId: ctx.requestId,
      },
      (tx) => ({
        status: 201,
        body: getTransferService().create(
          tx,
          {
            ...input,
            clientOperationId: toClientOperationId(authCtx.user.id, key),
          },
          transferCtx,
        ),
      }),
    );
  }

  const dto = withTransaction((tx) =>
    getTransferService().create(tx, input, transferCtx),
  );
  return resource(dto, 201);
});
