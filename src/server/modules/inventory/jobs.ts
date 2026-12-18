import type { Clock } from "@/lib/clock";
import { createLogger } from "@/lib/logger";
import { withTransaction } from "@/server/db/tx";
import type { AuditSink } from "./ports";
import { createInventoryService } from "./service";
import type { AssignedTotalInput, ReconciliationReport } from "./types";

export interface NightlyReconciliationOptions {
  /**
   * Complete assigned snapshot, normally
   * `AssignmentService.getOutstandingTotals(tx)` from LLD 07. Inventory never
   * imports assignments; the scheduler entrypoint supplies this.
   */
  loadExpectedAssigned: (
    tx: Parameters<Parameters<typeof withTransaction>[0]>[0],
  ) => AssignedTotalInput[];
  clock: Clock;
  audit: AuditSink;
  /** Repair stays manual unless operations enable it (LLD 04 §8.6). */
  repair?: boolean;
}

export interface NightlyReconciliationResult {
  exitCode: 0 | 2;
  report: ReconciliationReport;
}

/**
 * Nightly job hook: one IMMEDIATE transaction, scheduled-trigger audit row,
 * summary log and an exit code of 0 when the books balance, 2 on drift.
 */
export function runNightlyReconciliation(
  options: NightlyReconciliationOptions,
): NightlyReconciliationResult {
  const logger = createLogger();
  const service = createInventoryService({
    clock: options.clock,
    audit: options.audit,
  });

  const report = withTransaction((tx) =>
    service.reconcile(tx, {
      expectedAssigned: options.loadExpectedAssigned(tx),
      repair: options.repair ?? false,
      trigger: "SCHEDULED",
    }),
  );

  logger(
    report.ok ? "info" : "error",
    {
      trigger: report.trigger,
      ok: report.ok,
      repaired: report.repaired,
      driftRows: report.driftRows.length,
      assetDriftRows: report.assetDriftRows.length,
      difference: report.global.difference,
    },
    "inventory.reconciliation.nightly",
  );

  return { exitCode: report.ok ? 0 : 2, report };
}
