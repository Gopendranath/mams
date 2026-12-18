import { collection } from "@/lib/api";
import { apiRoute } from "@/lib/http";
import { parseBody, parseQuery } from "@/lib/validation";
import {
  requireBaseScope,
  requirePermission,
} from "@/server/authorization/guards";
import { withReadTransaction } from "@/server/db/tx";
import {
  idempotent,
  requireIdempotencyKey,
} from "@/server/modules/platform/idempotency/service";
import { createRuntimePurchaseService } from "@/server/modules/purchases/runtime";
import {
  createPurchaseSchema,
  purchasesQuerySchema,
} from "@/server/modules/purchases/schema";
import { requireAuth } from "@/server/session";

/**
 * `POST /api/v1/purchases` (LLD 05 §7.1) and `GET /api/v1/purchases` (§7.2).
 * Guard order follows LLD 02: authenticate (401) → permission (403) → base
 * scope (404). The service owns posting; `idempotent()` owns the transaction,
 * replay and client-operation storage.
 */
export const POST = apiRoute(async (req, ctx) => {
  const auth = await requireAuth(req, ctx.requestId);
  requirePermission(auth, "purchase:create");

  const body = await parseBody(req, createPurchaseSchema);
  requireBaseScope(auth, body.baseId);
  const idempotencyKey = requireIdempotencyKey(req);

  const service = createRuntimePurchaseService();
  return idempotent(
    req,
    { userId: auth.user.id, requestBody: body, requestId: ctx.requestId },
    (tx) => ({
      status: 201,
      body: service.create(tx, body, auth, idempotencyKey, {
        requestId: ctx.requestId,
        ipAddress: auth.ipAddress ?? null,
        userAgent: auth.userAgent ?? null,
      }),
    }),
  );
});

export const GET = apiRoute(async (req, ctx) => {
  const auth = await requireAuth(req, ctx.requestId);
  requirePermission(auth, "purchase:read");

  const query = parseQuery(req.nextUrl, purchasesQuerySchema);
  if (query.baseId) requireBaseScope(auth, query.baseId);

  const service = createRuntimePurchaseService();
  const page = withReadTransaction((tx) => service.list(tx, query, auth));
  return collection(page.items, page.meta);
});
