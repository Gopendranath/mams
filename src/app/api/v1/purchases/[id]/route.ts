import { resource } from "@/lib/api";
import { apiRoute } from "@/lib/http";
import { parseParams } from "@/lib/validation";
import { requirePermission } from "@/server/authorization/guards";
import { withReadTransaction } from "@/server/db/tx";
import { createRuntimePurchaseService } from "@/server/modules/purchases/runtime";
import {
  type PurchaseIdParams,
  purchaseIdParamsSchema,
} from "@/server/modules/purchases/schema";
import { requireAuth } from "@/server/session";

/**
 * `GET /api/v1/purchases/{id}` (LLD 05 §7.3). The service re-asserts base
 * scope and resolves serial numbers through the inventory port; a missing or
 * out-of-scope document is the same `404 NOT_FOUND`.
 */
export const GET = apiRoute<PurchaseIdParams>(async (req, ctx, params) => {
  const auth = await requireAuth(req, ctx.requestId);
  requirePermission(auth, "purchase:read");

  const { id } = parseParams(params, purchaseIdParamsSchema);
  const service = createRuntimePurchaseService();
  const purchase = withReadTransaction((tx) => service.getById(tx, id, auth));
  return resource(purchase);
});
