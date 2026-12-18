import type { Clock } from "@/lib/clock";
import { type Logger, createLogger } from "@/lib/logger";
import type { AuthContext } from "@/server/authorization/types";
import type { Tx } from "@/server/db/tx";
import type { InventoryService } from "@/server/modules/inventory/types";
import { baseNotFound, equipmentTypeNotFound } from "./errors";
import {
  deriveNetMovementRows,
  deriveSummary,
  netMovementTotals,
  resolvePeriod,
  summaryWarnings,
  zeroMovementAggregate,
} from "./formulas";
import type { AssignmentService } from "./ports";
import { type DashboardRepository, dashboardRepository } from "./repository";
import type {
  DashboardMeta,
  DashboardPeriod,
  DashboardQuery,
  DashboardService,
  MovementAggregate,
  NetMovementResponse,
  ResolvedBaseScope,
  SummaryResponse,
} from "./types";

export interface DashboardServiceDeps {
  clock: Clock;
  assignment: AssignmentService;
  /** Narrow dependency on LLD 04's read model, not its whole service. */
  inventory: Pick<InventoryService, "getInTransit">;
  repository?: DashboardRepository;
  logger?: Logger;
}

/**
 * Turns the authenticated base scope into the dashboard's read scope.
 * Admin is `ALL` (base ids resolved inside the snapshot); a named base is
 * `SINGLE`; every other role is exactly its `user_base_access` set.
 */
export function resolveDashboardScope(
  ctx: AuthContext,
  baseId?: string,
): ResolvedBaseScope {
  if (baseId) return { mode: "SINGLE", baseIds: [baseId] };
  if (ctx.scope.kind === "all") return { mode: "ALL", baseIds: [] };
  return { mode: "ACCESSIBLE", baseIds: [...ctx.scope.baseIds].sort() };
}

function assertRequestedBaseInScope(
  baseId: string | undefined,
  scope: ResolvedBaseScope,
): void {
  if (!baseId || scope.mode === "ALL") return;
  if (!scope.baseIds.includes(baseId)) throw baseNotFound();
}

function buildMeta(
  query: DashboardQuery,
  resolvedBaseCount: number,
  generatedAt: string,
): DashboardMeta {
  return {
    generatedAt,
    filters: {
      baseId: query.baseId ?? null,
      equipmentTypeId: query.equipmentTypeId ?? null,
    },
    resolvedBaseCount,
  };
}

interface SnapshotFigures {
  baseIds: string[];
  movements: MovementAggregate;
  assigned: number;
  inTransit: number;
}

/**
 * Dashboard service (LLD 08 §6). All figures come from one deferred read
 * snapshot; assigned and in-transit are read through 07 and 04's ports.
 */
export function createDashboardService(
  deps: DashboardServiceDeps,
): DashboardService {
  const repository = deps.repository ?? dashboardRepository;
  const logger = deps.logger ?? createLogger();
  const { clock } = deps;

  function baseIdsInSnapshot(tx: Tx, scope: ResolvedBaseScope): string[] {
    return scope.mode === "ALL"
      ? repository.listBaseIds(tx)
      : [...scope.baseIds];
  }

  function assertCatalogFilters(tx: Tx, query: DashboardQuery): void {
    if (query.baseId && !repository.findActiveBase(tx, query.baseId)) {
      throw baseNotFound();
    }
    if (
      query.equipmentTypeId &&
      !repository.findEquipmentType(tx, query.equipmentTypeId)
    ) {
      throw equipmentTypeNotFound(query.equipmentTypeId);
    }
  }

  function getSummary(
    query: DashboardQuery,
    scope: ResolvedBaseScope,
  ): SummaryResponse {
    const now = clock.now();
    const generatedAt = now.toISOString();
    const period = resolvePeriod(query, generatedAt.slice(0, 10));
    assertRequestedBaseInScope(query.baseId, scope);

    if (!query.baseId && scope.mode !== "ALL" && scope.baseIds.length === 0) {
      return {
        data: deriveSummary(zeroMovementAggregate, 0, 0, period),
        meta: buildMeta(query, 0, generatedAt),
      };
    }

    const snapshot: SnapshotFigures = repository.readSnapshot((tx) => {
      const baseIds = baseIdsInSnapshot(tx, scope);
      assertCatalogFilters(tx, query);
      if (baseIds.length === 0) {
        return {
          baseIds,
          movements: zeroMovementAggregate,
          assigned: 0,
          inTransit: 0,
        };
      }

      const movements = repository.aggregateMovements(tx, {
        baseIds,
        from: period.from,
        to: period.to,
        ...(query.equipmentTypeId
          ? { equipmentTypeId: query.equipmentTypeId }
          : {}),
      });
      const assigned = deps.assignment
        .getAssignedAt(tx, {
          baseIds,
          at: period.to,
          ...(query.equipmentTypeId
            ? { equipmentTypeId: query.equipmentTypeId }
            : {}),
        })
        .reduce((sum, row) => sum + row.assignedQty, 0);

      let inTransit = 0;
      for (const baseId of baseIds) {
        inTransit += deps.inventory.getInTransit(tx, {
          asOf: period.to,
          baseId,
          ...(query.equipmentTypeId
            ? { equipmentTypeId: query.equipmentTypeId }
            : {}),
        }).totalQty;
      }
      return { baseIds, movements, assigned, inTransit };
    });

    const metrics = deriveSummary(
      snapshot.movements,
      snapshot.assigned,
      snapshot.inTransit,
      period,
    );
    for (const warning of summaryWarnings(metrics)) {
      logger("warn", warning.details, warning.event);
    }
    return {
      data: metrics,
      meta: buildMeta(query, snapshot.baseIds.length, generatedAt),
    };
  }

  function getNetMovement(
    query: DashboardQuery,
    scope: ResolvedBaseScope,
  ): NetMovementResponse {
    const now = clock.now();
    const generatedAt = now.toISOString();
    const period: DashboardPeriod = resolvePeriod(
      query,
      generatedAt.slice(0, 10),
    );
    assertRequestedBaseInScope(query.baseId, scope);

    if (!query.baseId && scope.mode !== "ALL" && scope.baseIds.length === 0) {
      return emptyNetMovement(period, query, generatedAt);
    }

    const snapshot = repository.readSnapshot((tx) => {
      const baseIds = baseIdsInSnapshot(tx, scope);
      assertCatalogFilters(tx, query);
      const rows =
        baseIds.length === 0
          ? []
          : repository.netMovementByEquipmentType(tx, {
              baseIds,
              from: period.from,
              to: period.to,
              ...(query.equipmentTypeId
                ? { equipmentTypeId: query.equipmentTypeId }
                : {}),
            });
      return { baseIds, rows };
    });

    const rows = deriveNetMovementRows(snapshot.rows);
    return {
      data: { period, totals: netMovementTotals(rows), rows },
      meta: buildMeta(query, snapshot.baseIds.length, generatedAt),
    };
  }

  return { getSummary, getNetMovement };
}

function emptyNetMovement(
  period: DashboardPeriod,
  query: DashboardQuery,
  generatedAt: string,
): NetMovementResponse {
  return {
    data: {
      period,
      totals: {
        purchases: 0,
        transfersIn: 0,
        transfersOut: 0,
        netMovement: 0,
      },
      rows: [],
    },
    meta: buildMeta(query, 0, generatedAt),
  };
}
