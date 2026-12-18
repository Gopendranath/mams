import { collection } from "@/lib/api";
import { apiRoute } from "@/lib/http";
import { pageMeta } from "@/lib/pagination";
import { parseQuery } from "@/lib/validation";
import { withReadTransaction } from "@/server/db/tx";
import { createLocalAuthPort } from "@/server/modules/inventory/ports";
import {
  ledgerQuerySchema,
  type LedgerQuery,
} from "@/server/modules/inventory/schema";
import { listMovements } from "@/server/modules/inventory/repository";

export const GET = apiRoute(async (req, ctx) => {
  const auth = createLocalAuthPort();
  const authCtx = await auth.requireAuth(req, ctx.requestId);
  auth.requirePermission(authCtx, "inventory:read");
  const query: LedgerQuery = parseQuery(req.nextUrl, ledgerQuerySchema);
  if (query.baseId) auth.requireBaseScope(authCtx, query.baseId);
  const scope = auth.baseScopeFilter(authCtx);
  const baseIds = scope.kind === "all" ? "ALL" : scope.baseIds;

  const page = withReadTransaction((tx) => listMovements(tx, query, baseIds));
  return collection(
    page.rows,
    pageMeta(page.total, { page: query.page, pageSize: query.pageSize }),
  );
});
