import { TriangleAlert } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { DashboardFilterBar } from "@/components/dashboard/dashboard-filter-bar";
import {
  loadBaseFilterOptions,
  loadEquipmentFilterOptions,
} from "@/components/dashboard/filter-options";
import { NetMovementTable } from "@/components/dashboard/net-movement-table";
import { EmptyState } from "@/components/domain/empty-state";
import { KpiTile } from "@/components/domain/kpi-tile";
import { PageHeader } from "@/components/domain/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { systemClock } from "@/lib/clock";
import { AppError } from "@/lib/errors";
import {
  formatPeriod,
  formatQuantity,
  formatSignedQuantity,
} from "@/lib/format";
import {
  pickSearchParams,
  type SearchParams,
  withQuery,
} from "@/lib/search-params";
import type { AuthContext } from "@/server/authorization/types";
import { requirePageAuth } from "@/server/session";
import { resolvePeriod } from "@/server/modules/dashboard/formulas";
import {
  dashboardQuerySchema,
  type DashboardQueryInput,
} from "@/server/modules/dashboard/schema";
import {
  createDashboardService,
  resolveDashboardScope,
} from "@/server/modules/dashboard/service";
import type {
  DashboardPeriod,
  NetMovementResponse,
  SummaryResponse,
} from "@/server/modules/dashboard/types";
import { getAssignmentService } from "@/server/modules/assignments/service";
import { auditService } from "@/server/modules/audit/audit.service";
import { createInventoryService } from "@/server/modules/inventory/service";

export const metadata: Metadata = { title: "Dashboard" };

const FILTER_KEYS = ["from", "to", "baseId", "equipmentTypeId"] as const;

type DashboardPageProps = {
  searchParams: Promise<SearchParams>;
};

type DashboardRead = {
  summary: SummaryResponse | null;
  netMovement: NetMovementResponse | null;
  readError: string | null;
};

function ledgerHref(params: Record<string, string | undefined>): string {
  return withQuery("/inventory/ledger", params);
}

/** Reads both dashboard figures in one guarded step, keeping any partial result. */
function readDashboard(
  auth: AuthContext,
  query: DashboardQueryInput,
): DashboardRead {
  const read: DashboardRead = {
    summary: null,
    netMovement: null,
    readError: null,
  };
  try {
    const service = createDashboardService({
      clock: systemClock,
      assignment: getAssignmentService(),
      inventory: createInventoryService({
        clock: systemClock,
        audit: auditService,
      }),
    });
    const scope = resolveDashboardScope(auth, query.baseId);
    read.summary = service.getSummary(query, scope);
    read.netMovement = service.getNetMovement(query, scope);
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    read.readError = error.message;
  }
  return read;
}

/** The scope-carrying filters shared by every ledger link on the page. */
function scopeParams(query: DashboardQueryInput): Record<string, string> {
  return {
    ...(query.baseId ? { baseId: query.baseId } : {}),
    ...(query.equipmentTypeId
      ? { equipmentTypeId: query.equipmentTypeId }
      : {}),
  };
}

function FilterBarFallback() {
  return (
    <div
      aria-hidden="true"
      className="min-h-32 rounded-xl border border-line bg-surface"
    />
  );
}

function FilterAlerts({
  filterError,
  readError,
}: {
  filterError: string | null;
  readError: string | null;
}) {
  return (
    <>
      {filterError ? (
        <Alert className="border-warn/40 bg-warn-soft text-warn">
          <TriangleAlert aria-hidden="true" />
          <AlertTitle>Invalid filters</AlertTitle>
          <AlertDescription className="text-warn">
            {filterError}
          </AlertDescription>
        </Alert>
      ) : null}

      {readError ? (
        <Alert variant="destructive">
          <TriangleAlert aria-hidden="true" />
          <AlertTitle>Could not read the dashboard</AlertTitle>
          <AlertDescription>
            {readError} Clear the filters and try again.
          </AlertDescription>
          <div className="col-span-full pt-2">
            <Button asChild variant="outline">
              <Link href="/dashboard">Reset filters</Link>
            </Button>
          </div>
        </Alert>
      ) : null}
    </>
  );
}

function NoBasesNotice({ role }: { role: AuthContext["user"]["role"] }) {
  const isAdmin = role === "ADMIN";
  return (
    <div className="rounded-xl bg-card shadow-card">
      <EmptyState
        title={isAdmin ? "No bases exist yet" : "No bases are in your scope"}
        description={
          isAdmin
            ? "Create a base first. Balances and movements are always attributed to one."
            : "An Admin grants base access. Until one is granted, there is nothing your account may read."
        }
        action={
          isAdmin ? (
            <Button asChild variant="outline">
              <Link href="/admin/bases">Manage bases</Link>
            </Button>
          ) : undefined
        }
      />
    </div>
  );
}

function SummaryWarnings({ summary }: { summary: SummaryResponse }) {
  return (
    <>
      {summary.data.reconciliationDifference !== 0 ? (
        <Alert className="border-warn/40 bg-warn-soft text-warn">
          <TriangleAlert aria-hidden="true" />
          <AlertTitle>
            Ledger and balances disagree by{" "}
            {formatQuantity(summary.data.reconciliationDifference)}
          </AlertTitle>
          <AlertDescription className="text-warn">
            A malformed ledger row can cause this. Run reconciliation from
            Inventory to find the drift.
          </AlertDescription>
        </Alert>
      ) : null}
      {summary.data.availableAssets < 0 ? (
        <Alert className="border-warn/40 bg-warn-soft text-warn">
          <TriangleAlert aria-hidden="true" />
          <AlertTitle>Available is negative</AlertTitle>
          <AlertDescription className="text-warn">
            Assigned stock exceeds closing stock at the period end. Check
            whether a backdated correction is involved.
          </AlertDescription>
        </Alert>
      ) : null}
    </>
  );
}

type PositionSectionProps = {
  summary: SummaryResponse;
  period: DashboardPeriod;
  filterParams: Record<string, string>;
  periodParams: Record<string, string>;
};

function PositionSection({
  summary,
  period,
  filterParams,
  periodParams,
}: PositionSectionProps) {
  return (
    <section aria-labelledby="position-heading" className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="position-heading" className="text-title font-semibold text-ink">
          Period position
        </h2>
        <p className="font-mono text-xs text-ink-muted">
          {formatPeriod(period.from, period.to)} · end exclusive
        </p>
      </div>
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-[1.5fr_repeat(4,minmax(0,1fr))]">
        <KpiTile
          emphasis
          className="col-span-2 xl:col-span-1"
          label="Closing balance"
          value={formatQuantity(summary.data.closingBalance)}
          unit="units"
          context={`As of ${period.to}, end exclusive`}
          href={ledgerHref({
            to: period.to,
            ...filterParams,
          })}
        />
        <KpiTile
          label="Opening"
          value={formatQuantity(summary.data.openingBalance)}
          unit="units"
          context={`Before ${period.from}`}
          href={ledgerHref({
            to: period.from,
            ...filterParams,
          })}
        />
        <KpiTile
          label="Net movement"
          value={formatSignedQuantity(summary.data.netMovement)}
          unit="units"
          context="Purchases + transfers in − transfers out"
          href={ledgerHref(periodParams)}
        />
        <KpiTile
          label="Assigned"
          value={formatQuantity(summary.data.assignedAssets)}
          unit="units"
          context="Allocated at period end"
          href="/assignments"
        />
        <KpiTile
          label="Expended"
          value={formatQuantity(summary.data.expended)}
          unit="units"
          context="Consumed in the period"
          href={ledgerHref({ ...periodParams, kind: "EXPENDITURE" })}
        />
      </div>
      <dl className="grid gap-4 rounded-xl border border-line bg-surface px-4 py-3 sm:grid-cols-2">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <dt className="text-label font-semibold uppercase text-ink-muted">
            Available
          </dt>
          <dd className="font-mono text-mono tabular-nums text-ink">
            {formatQuantity(summary.data.availableAssets)}
            <span className="ml-2 text-xs text-ink-muted">
              closing minus assigned
            </span>
          </dd>
        </div>
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <dt className="text-label font-semibold uppercase text-ink-muted">
            In transit
          </dt>
          <dd className="font-mono text-mono tabular-nums text-ink">
            {formatQuantity(summary.data.inTransit)}
            <span className="ml-2 text-xs text-ink-muted">
              dispatched, not received
            </span>
          </dd>
        </div>
      </dl>
    </section>
  );
}

function NetMovementSection({
  netMovement,
  period,
  periodParams,
}: {
  netMovement: NetMovementResponse;
  period: DashboardPeriod;
  periodParams: Record<string, string>;
}) {
  return (
    <section aria-labelledby="net-movement-heading" className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h2
            id="net-movement-heading"
            className="text-title font-semibold text-ink"
          >
            Net movement
          </h2>
          <p className="text-body text-ink-muted">
            Purchases, transfers in and transfers out per equipment type.
            Expenditures and adjustments are excluded.
          </p>
        </div>
        <Button asChild variant="ghost" size="sm">
          <Link href={ledgerHref(periodParams)}>View in ledger</Link>
        </Button>
      </div>
      <NetMovementTable
        rows={netMovement.data.rows}
        totals={netMovement.data.totals}
        period={period}
      />
    </section>
  );
}

export default async function DashboardPage({
  searchParams,
}: DashboardPageProps) {
  const [params, auth] = await Promise.all([searchParams, requirePageAuth()]);

  const rawQuery = pickSearchParams(params, FILTER_KEYS);
  const parsed = dashboardQuerySchema.safeParse(rawQuery);
  const query = parsed.success ? parsed.data : {};
  const filterError = parsed.success
    ? null
    : "The filters in this address are not valid, so the current month is shown instead.";

  const bases = loadBaseFilterOptions(auth.scope);
  const equipmentTypes = loadEquipmentFilterOptions();

  const { summary, netMovement, readError } = readDashboard(auth, query);

  const today = systemClock.now().toISOString().slice(0, 10);
  const period = summary?.data.period ?? resolvePeriod(query, today);
  const filterParams = scopeParams(query);
  const periodParams = {
    from: period.from,
    to: period.to,
    ...filterParams,
  };
  const noBases =
    summary !== null && summary.meta.resolvedBaseCount === 0 && !query.baseId;

  const filterBar = (
    <Suspense fallback={<FilterBarFallback />}>
      <DashboardFilterBar
        key={`${period.from}-${period.to}-${query.baseId ?? "all"}-${query.equipmentTypeId ?? "all"}`}
        bases={bases}
        equipmentTypes={equipmentTypes}
        initial={{
          from: period.from,
          to: period.to,
          ...(query.baseId ? { baseId: query.baseId } : {}),
          ...(query.equipmentTypeId
            ? { equipmentTypeId: query.equipmentTypeId }
            : {}),
        }}
      />
    </Suspense>
  );

  return (
    <div className="flex flex-col gap-8 md:gap-10">
      <PageHeader
        title="Overview"
        description="Stock position across your bases for the selected period, with the ledger behind every figure."
        actions={
          <>
            <Button asChild variant="outline">
              <Link href="/inventory/ledger">Open ledger</Link>
            </Button>
            <Button asChild>
              <Link href="/purchases">Record purchase</Link>
            </Button>
          </>
        }
      />

      <FilterAlerts filterError={filterError} readError={readError} />

      {noBases && !readError ? <NoBasesNotice role={auth.user.role} /> : null}

      {summary && netMovement && !noBases ? (
        <>
          <SummaryWarnings summary={summary} />
          <PositionSection
            summary={summary}
            period={period}
            filterParams={filterParams}
            periodParams={periodParams}
          />
          {filterBar}
          <NetMovementSection
            netMovement={netMovement}
            period={period}
            periodParams={periodParams}
          />
        </>
      ) : (
        filterBar
      )}
    </div>
  );
}
