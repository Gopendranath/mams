"use client";

import { ShieldCheck, TriangleAlert } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/domain/confirm-dialog";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ApiRequestError, postJson } from "@/lib/api-client";
import { formatQuantity } from "@/lib/format";
import { cn } from "@/lib/utils";

interface ReconciliationReport {
  ok: boolean;
  repaired: boolean;
  trigger: "MANUAL" | "SCHEDULED";
  rowsChecked: number;
  driftRows: Array<{ repaired: boolean; blockedReason?: string }>;
  assetDriftRows: unknown[];
  global: {
    onHandTotal: number;
    inTransitTotal: number;
    conservedTotal: number;
    expectedConservedTotal: number;
    difference: number;
  };
  startedAt: string;
  finishedAt: string;
}

type Result = {
  ok: boolean;
  repaired: boolean;
  rowsChecked: number;
  driftCount: number;
  repairedCount: number;
  blockedCount: number;
  assetDriftCount: number;
  difference: number;
  onHandTotal: number;
  inTransitTotal: number;
  conservedTotal: number;
  expectedConservedTotal: number;
};

function toResult(report: ReconciliationReport): Result {
  return {
    ok: report.ok,
    repaired: report.repaired,
    rowsChecked: report.rowsChecked,
    driftCount: report.driftRows.length,
    repairedCount: report.driftRows.filter((row) => row.repaired).length,
    blockedCount: report.driftRows.filter((row) => !row.repaired).length,
    assetDriftCount: report.assetDriftRows.length,
    difference: report.global.difference,
    onHandTotal: report.global.onHandTotal,
    inTransitTotal: report.global.inTransitTotal,
    conservedTotal: report.global.conservedTotal,
    expectedConservedTotal: report.global.expectedConservedTotal,
  };
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-ink-muted">{label}</dt>
      <dd className="font-mono tabular-nums text-ink">{value}</dd>
    </div>
  );
}

/**
 * Admin reconciliation: a check-only run first, then an explicit repair of
 * the projection when drift is found. The balances are never repaired
 * silently.
 */
export function ReconciliationPanel() {
  const router = useRouter();
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function run(repair: boolean) {
    setPending(true);
    setError(null);
    try {
      const response = await postJson<{ data: ReconciliationReport }>(
        "/api/v1/inventory/reconciliation",
        { repair },
      );
      const next = toResult(response.data);
      setResult(next);
      if (repair && next.repaired) {
        toast.success(
          next.blockedCount > 0
            ? "Repair finished with blocked rows"
            : "Balances repaired",
          {
            description:
              next.blockedCount > 0
                ? "Some rows stayed blocked because assigned stock would exceed on-hand. Review the summary below."
                : "The balance projection was rewritten from the ledger. Review the summary below.",
          },
        );
        router.refresh();
      } else if (next.ok) {
        toast.success("Reconciliation passed", {
          description: "The balances projection matches the ledger.",
        });
      } else {
        toast.warning("Reconciliation found drift", {
          description:
            "Review the summary and repair only if the ledger is trusted.",
        });
      }
    } catch (caught) {
      setError(
        caught instanceof ApiRequestError
          ? caught.message
          : "Reconciliation could not run. Check your connection and retry.",
      );
    } finally {
      setPending(false);
    }
  }

  const canRepair =
    result !== null && !result.repaired && result.driftCount > 0;

  return (
    <section
      aria-labelledby="reconciliation-heading"
      className="rounded-xl border border-line bg-surface p-4 md:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2
            id="reconciliation-heading"
            className="text-title font-semibold text-ink"
          >
            Reconciliation
          </h2>
          <p className="max-w-xl text-body text-ink-muted">
            Compares the balances projection with the ledger. Checking writes
            nothing; repairing rewrites the projection from the ledger. Every
            run is audited.
          </p>
        </div>
        <ConfirmDialog
          trigger={
            <Button
              variant="outline"
              className="h-11 md:h-9"
              disabled={pending}
            >
              Run check
            </Button>
          }
          title="Check balances against the ledger?"
          consequence="This reads every stock movement and compares it with the balances projection. Nothing is written during the check."
          details={[
            { label: "Scope", value: "All bases", mono: false },
            { label: "Mode", value: "Check only", mono: false },
            { label: "Writes", value: "None", mono: false },
            { label: "Audit", value: "One event", mono: false },
          ]}
          confirmLabel="Run check"
          onConfirm={() => run(false)}
        />
      </div>

      <div aria-live="polite" className="mt-4 empty:mt-0">
        {result ? (
          <div
            className={cn(
              "flex gap-2 rounded-lg border px-2.5 py-2 text-sm",
              result.ok || (result.repaired && result.blockedCount === 0)
                ? "border-ok/40 bg-ok-soft text-ok"
                : "border-warn/40 bg-warn-soft text-warn",
            )}
          >
            {result.ok || (result.repaired && result.blockedCount === 0) ? (
              <ShieldCheck
                className="mt-0.5 size-4 shrink-0"
                aria-hidden="true"
              />
            ) : (
              <TriangleAlert
                className="mt-0.5 size-4 shrink-0"
                aria-hidden="true"
              />
            )}
            <div className="min-w-0 space-y-1">
              <p className="font-medium">
                {result.repaired
                  ? result.blockedCount > 0
                    ? "Repair finished with blocked rows"
                    : "Drift repaired"
                  : result.ok
                    ? "Balances match the ledger"
                    : "Drift found"}
              </p>
              <dl className="grid gap-x-6 gap-y-1 text-xs sm:grid-cols-2">
                <Figure
                  label="Rows checked"
                  value={formatQuantity(result.rowsChecked)}
                />
                <Figure
                  label="Balance drift"
                  value={formatQuantity(result.driftCount)}
                />
                {result.repaired ? (
                  <Figure
                    label="Rows repaired"
                    value={formatQuantity(result.repairedCount)}
                  />
                ) : null}
                {result.repaired ? (
                  <Figure
                    label="Blocked"
                    value={formatQuantity(result.blockedCount)}
                  />
                ) : null}
                <Figure
                  label="Asset drift"
                  value={formatQuantity(result.assetDriftCount)}
                />
                <Figure
                  label="Conserved difference"
                  value={formatQuantity(result.difference)}
                />
                <Figure
                  label="On hand"
                  value={formatQuantity(result.onHandTotal)}
                />
                <Figure
                  label="In transit"
                  value={formatQuantity(result.inTransitTotal)}
                />
                <Figure
                  label="Conserved"
                  value={formatQuantity(result.conservedTotal)}
                />
                <Figure
                  label="Expected conserved"
                  value={formatQuantity(result.expectedConservedTotal)}
                />
              </dl>
              {result.assetDriftCount > 0 ? (
                <p className="text-xs">
                  Asset drift is reported only. It needs a separate asset
                  correction and is not repaired by this action.
                </p>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>

      {error ? (
        <Alert variant="destructive" className="mt-4">
          <TriangleAlert aria-hidden="true" />
          <AlertTitle>Reconciliation failed</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      {canRepair ? (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <ConfirmDialog
            trigger={
              <Button
                variant="outline"
                className="h-11 md:h-9"
                disabled={pending}
              >
                Repair balances
              </Button>
            }
            title="Rewrite the balances projection?"
            consequence="This rewrites inventory_balances from the ledger for every drifted row and cannot be undone from the UI. The ledger itself is never changed."
            details={[
              { label: "Scope", value: "All bases", mono: false },
              { label: "Mode", value: "Repair", mono: false },
              {
                label: "Writes",
                value: "inventory_balances",
                mono: false,
              },
              {
                label: "Drift",
                value: `${formatQuantity(result?.driftCount ?? 0)} rows`,
              },
            ]}
            confirmLabel="Repair balances"
            onConfirm={() => run(true)}
          />
          <p className="text-xs text-ink-muted">
            On-hand is always rebuilt from the ledger. Assigned stock is
            repaired from the assignment totals; a row whose expected assigned
            exceeds on-hand stays blocked.
          </p>
        </div>
      ) : null}
    </section>
  );
}
