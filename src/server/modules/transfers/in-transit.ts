import type { AuthContext } from "@/server/authorization/types";
import type { Tx } from "@/server/db/tx";
import type {
  InTransitSummary,
  InventoryService,
} from "@/server/modules/inventory/types";

/**
 * Thin adapter over LLD 04's `getInTransit` (LLD 06 §3, §8.3). It contains no
 * in-transit formula: the ledger definition, the `occurred_at < asOf`
 * exclusive bound and the dispatching-base attribution are all owned by
 * LLD 04. This module consumes them for operational meta only.
 */

export interface InTransitFilter {
  baseId?: string;
  equipmentTypeId?: string;
  asOf?: string;
}

/** Direct pass-through; `asOf` defaults inside LLD 04 to tomorrow. */
export function readInTransit(
  inventory: InventoryService,
  tx: Tx,
  filter: InTransitFilter = {},
): InTransitSummary {
  return inventory.getInTransit(tx, filter);
}

/**
 * Scope-aware read: Admin (or an explicit `baseId`) queries once; a scoped
 * multi-base caller queries once per base and sums, as LLD 06 §8.3 requires.
 */
export function readScopedInTransit(
  inventory: InventoryService,
  tx: Tx,
  ctx: AuthContext,
  filter: InTransitFilter = {},
): InTransitSummary {
  if (filter.baseId !== undefined || ctx.scope.kind === "all") {
    return inventory.getInTransit(tx, filter);
  }
  const rows = [...ctx.scope.baseIds]
    .sort()
    .flatMap(
      (baseId) => inventory.getInTransit(tx, { ...filter, baseId }).rows,
    );
  return {
    rows,
    totalQty: rows.reduce((sum, row) => sum + row.outstandingQty, 0),
  };
}
