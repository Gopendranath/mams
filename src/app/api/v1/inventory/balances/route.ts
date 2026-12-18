import { collection } from "@/lib/api";
import { apiRoute } from "@/lib/http";
import { pageMeta } from "@/lib/pagination";
import { parseQuery } from "@/lib/validation";
import { withReadTransaction } from "@/server/db/tx";
import { createLocalAuthPort } from "@/server/modules/inventory/ports";
import {
  balancesQuerySchema,
  type BalancesQuery,
} from "@/server/modules/inventory/schema";
import { listBalances } from "@/server/modules/inventory/repository";
import type { BalanceSnapshot } from "@/server/modules/inventory/types";

function toDto(row: {
  baseId: string;
  equipmentTypeId: string;
  onHandQty: number;
  assignedQty: number;
  updatedAt: string;
}): BalanceSnapshot {
  return {
    baseId: row.baseId,
    equipmentTypeId: row.equipmentTypeId,
    onHandQty: row.onHandQty,
    assignedQty: row.assignedQty,
    availableQty: row.onHandQty - row.assignedQty,
    updatedAt: row.updatedAt,
  };
}

export const GET = apiRoute(async (req, ctx) => {
  const auth = createLocalAuthPort();
  const authCtx = await auth.requireAuth(req, ctx.requestId);
  auth.requirePermission(authCtx, "inventory:read");
  const query: BalancesQuery = parseQuery(req.nextUrl, balancesQuerySchema);
  if (query.baseId) auth.requireBaseScope(authCtx, query.baseId);
  const scope = auth.baseScopeFilter(authCtx);
  const baseIds = scope.kind === "all" ? "ALL" : scope.baseIds;

  const page = withReadTransaction((tx) => listBalances(tx, query, baseIds));
  return collection(
    page.rows.map(toDto),
    pageMeta(page.total, { page: query.page, pageSize: query.pageSize }),
  );
});
