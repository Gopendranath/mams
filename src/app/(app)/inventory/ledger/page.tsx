import { Inbox, ScrollText } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { DataTableShell } from "@/components/domain/data-table-shell";
import { EmptyState } from "@/components/domain/empty-state";
import { PageHeader } from "@/components/domain/page-header";
import { AdjustmentDialog } from "@/components/inventory/adjustment-dialog";
import {
  loadBaseOptions,
  loadEquipmentOptions,
} from "@/components/inventory/filter-options";
import { InventoryFilterBar } from "@/components/inventory/inventory-filter-bar";
import { LedgerKindFilter } from "@/components/inventory/ledger-kind-filter";
import { MovementKindChip } from "@/components/inventory/movement-kind-chip";
import { PaginationFooter } from "@/components/inventory/pagination-footer";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { AppError } from "@/lib/errors";
import { formatSignedQuantity, formatTimestamp } from "@/lib/format";
import {
  pickSearchParams,
  type SearchParams,
  withQuery,
} from "@/lib/search-params";
import { hasPermission } from "@/server/authorization/permissions";
import { inBaseScope } from "@/server/authorization/scope";
import type { AuthContext } from "@/server/authorization/types";
import { withReadTransaction } from "@/server/db/tx";
import { requirePageAuth } from "@/server/session";
import { getCatalogReader } from "@/server/modules/catalog";
import { listMovements } from "@/server/modules/inventory/repository";
import {
  ledgerQuerySchema,
  type LedgerQuery,
} from "@/server/modules/inventory/schema";

export const metadata: Metadata = { title: "Inventory ledger" };
export const dynamic = "force-dynamic";

const HEADINGS = [
  { label: "Date", numeric: false },
  { label: "Movement", numeric: false },
  { label: "Equipment", numeric: false },
  { label: "Base", numeric: false },
  { label: "Reference", numeric: false },
  { label: "Quantity", numeric: true },
] as const;

type LedgerPageProps = {
  searchParams: Promise<SearchParams>;
};

type MovementRow = Awaited<ReturnType<typeof listMovements>>["rows"][number];

type EquipmentLabel = { name: string; unitOfMeasure: string };

type LedgerRead = {
  rows: MovementRow[];
  total: number;
  baseNames: Map<string, string>;
  equipmentRows: Map<string, EquipmentLabel>;
  readError: string | null;
};

function emptyLedgerRead(): LedgerRead {
  return {
    rows: [],
    total: 0,
    baseNames: new Map(),
    equipmentRows: new Map(),
    readError: null,
  };
}

/** One read transaction for the movement page and the labels it references. */
function readLedger(auth: AuthContext, query: LedgerQuery): LedgerRead {
  try {
    const result = withReadTransaction((tx) => {
      const page = listMovements(
        tx,
        query,
        auth.scope.kind === "all" ? "ALL" : [...auth.scope.baseIds].sort(),
      );
      const catalog = getCatalogReader();
      const equipment = catalog.getEquipmentTypes(tx, [
        ...new Set(page.rows.map((row) => row.equipmentTypeId)),
      ]);
      const names = new Map<string, string>();
      for (const baseId of new Set(page.rows.map((row) => row.baseId))) {
        const base = catalog.getBase(tx, baseId);
        names.set(baseId, base ? `${base.code} · ${base.name}` : baseId);
      }
      return { page, equipment, names };
    });
    return {
      rows: result.page.rows,
      total: result.page.total,
      equipmentRows: new Map(
        [...result.equipment].map(([id, row]) => [
          id,
          { name: row.name, unitOfMeasure: row.unitOfMeasure },
        ]),
      ),
      baseNames: result.names,
      readError: null,
    };
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    return { ...emptyLedgerRead(), readError: error.message };
  }
}

/** Every active filter except paging, so pagination links keep them. */
function paginationParamsFor(query: LedgerQuery): Record<string, string> {
  const params: Record<string, string> = {};
  if (query.from) params.from = query.from;
  if (query.to) params.to = query.to;
  if (query.baseId) params.baseId = query.baseId;
  if (query.equipmentTypeId) params.equipmentTypeId = query.equipmentTypeId;
  if (query.kind) params.kind = query.kind;
  if (query.assetId) params.assetId = query.assetId;
  if (query.pageSize !== 25) params.pageSize = String(query.pageSize);
  if (query.sort !== "recordedAt") params.sort = query.sort;
  if (query.order !== "desc") params.order = query.order;
  return params;
}

type LedgerQueryState = {
  query: LedgerQuery;
  filterError: string | null;
};

/** Valid filters win; an invalid address falls back to the defaults. */
function parseLedgerQuery(params: SearchParams): LedgerQueryState {
  const rawQuery = pickSearchParams(params, [
    "from",
    "to",
    "baseId",
    "equipmentTypeId",
    "kind",
    "assetId",
    "page",
    "pageSize",
    "sort",
    "order",
  ]);
  const parsed = ledgerQuerySchema.safeParse(rawQuery);
  if (parsed.success) return { query: parsed.data, filterError: null };
  return {
    query: ledgerQuerySchema.parse({}),
    filterError: "Some filters in the address were not valid and were ignored.",
  };
}

function isOutOfScope(auth: AuthContext, baseId?: string): boolean {
  return baseId ? !inBaseScope(auth.scope, baseId) : false;
}

function FilterBarFallback() {
  return (
    <div
      aria-hidden="true"
      className="min-h-32 rounded-xl border border-line bg-surface"
    />
  );
}

function LedgerActions({
  bases,
  equipmentTypes,
  canAdjust,
  defaultBaseId,
  defaultEquipmentTypeId,
}: {
  bases: ReturnType<typeof loadBaseOptions>;
  equipmentTypes: ReturnType<typeof loadEquipmentOptions>;
  canAdjust: boolean;
  defaultBaseId?: string;
  defaultEquipmentTypeId?: string;
}) {
  return (
    <>
      <Button asChild variant="outline" className="h-11 md:h-9">
        <Link href="/inventory">View balances</Link>
      </Button>
      {canAdjust ? (
        <AdjustmentDialog
          bases={bases}
          equipmentTypes={equipmentTypes}
          defaultBaseId={defaultBaseId}
          defaultEquipmentTypeId={defaultEquipmentTypeId}
        />
      ) : null}
    </>
  );
}

function LedgerAlerts({
  filterError,
  outOfScope,
  readError,
}: {
  filterError: string | null;
  outOfScope: boolean;
  readError: string | null;
}) {
  return (
    <>
      {filterError ? (
        <Alert className="border-warn/40 bg-warn-soft text-warn">
          <AlertTitle>Invalid filters</AlertTitle>
          <AlertDescription className="text-warn">
            {filterError}
          </AlertDescription>
        </Alert>
      ) : null}

      {outOfScope ? (
        <Alert variant="destructive">
          <AlertTitle>Base not found</AlertTitle>
          <AlertDescription>
            The selected base is not in your scope. Clear the filter to see the
            bases you can read.
          </AlertDescription>
          <div className="col-span-full pt-2">
            <Button asChild variant="outline">
              <Link href="/inventory/ledger">Clear filters</Link>
            </Button>
          </div>
        </Alert>
      ) : null}

      {readError ? (
        <Alert variant="destructive">
          <AlertTitle>Could not read the ledger</AlertTitle>
          <AlertDescription>{readError}</AlertDescription>
        </Alert>
      ) : null}
    </>
  );
}

function MovementTable({
  rows,
  baseNames,
  equipmentRows,
}: {
  rows: MovementRow[];
  baseNames: Map<string, string>;
  equipmentRows: Map<string, EquipmentLabel>;
}) {
  return (
    <Table containerLabel="Stock movement ledger">
      <TableCaption className="sr-only">
        Stock movements with business date, kind, equipment, base, document
        reference and signed quantity
      </TableCaption>
      <TableHeader className="bg-surface-sunken">
        <TableRow className="border-line hover:bg-transparent">
          {HEADINGS.map((heading) => (
            <TableHead
              key={heading.label}
              scope="col"
              className={
                heading.numeric
                  ? "h-10 px-4 text-right text-label font-semibold uppercase text-ink-secondary"
                  : "h-10 px-4 text-label font-semibold uppercase text-ink-secondary"
              }
            >
              {heading.label}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => {
          const equipment = equipmentRows.get(row.equipmentTypeId);
          return (
            <TableRow key={row.id} className="border-line align-top">
              <TableCell className="px-4 py-3">
                <time
                  dateTime={row.occurredAt}
                  className="font-mono text-mono text-ink"
                >
                  {row.occurredAt}
                </time>
                <p className="mt-0.5 text-xs text-ink-muted">
                  Recorded {formatTimestamp(row.recordedAt)}
                </p>
              </TableCell>
              <TableCell className="px-4 py-3">
                <MovementKindChip kind={row.kind} />
              </TableCell>
              <TableCell className="px-4 py-3">
                <p className="text-ink">
                  {equipment?.name ?? row.equipmentTypeId}
                </p>
                <p className="text-xs text-ink-muted">
                  {equipment?.unitOfMeasure ?? "unit"}
                </p>
              </TableCell>
              <TableCell className="px-4 py-3 text-ink-secondary">
                {baseNames.get(row.baseId) ?? row.baseId}
              </TableCell>
              <TableCell className="max-w-64 px-4 py-3">
                <p className="text-label font-semibold uppercase text-ink-muted">
                  {row.sourceType}
                </p>
                <p className="break-all font-mono text-xs text-ink-secondary">
                  {row.sourceId}
                </p>
                {row.assetId ? (
                  <p className="break-all font-mono text-xs text-ink-muted">
                    Asset {row.assetId}
                  </p>
                ) : null}
              </TableCell>
              <TableCell className="px-4 py-3 text-right">
                <span
                  className={
                    row.quantityDelta < 0
                      ? "font-mono text-mono font-semibold tabular-nums text-danger"
                      : "font-mono text-mono font-semibold tabular-nums text-ok"
                  }
                >
                  {formatSignedQuantity(row.quantityDelta)}
                </span>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

function MovementEmptyState({
  beyondEnd,
  filtersActive,
  paginationParams,
}: {
  beyondEnd: boolean;
  filtersActive: boolean;
  paginationParams: Record<string, string>;
}) {
  if (beyondEnd) {
    return (
      <EmptyState
        headingLevel={3}
        icon={ScrollText}
        title="This page is past the last movement"
        description="The list changed or the page number is too high."
        action={
          <Button asChild variant="outline">
            <Link
              href={withQuery("/inventory/ledger", {
                ...paginationParams,
                page: 1,
              })}
            >
              Back to first page
            </Link>
          </Button>
        }
      />
    );
  }
  return (
    <EmptyState
      headingLevel={3}
      icon={Inbox}
      title={
        filtersActive
          ? "No movements match these filters"
          : "No movements recorded yet"
      }
      description={
        filtersActive
          ? "Try a wider date range, another base or another movement kind."
          : "Purchases, transfers, expenditures and adjustments appear here as they are posted."
      }
      action={
        filtersActive ? (
          <Button asChild variant="outline">
            <Link href="/inventory/ledger">Clear filters</Link>
          </Button>
        ) : (
          <Button asChild variant="outline">
            <Link href="/purchases">Record purchase</Link>
          </Button>
        )
      }
    />
  );
}

function LedgerResults({
  query,
  read,
  paginationParams,
}: {
  query: LedgerQuery;
  read: LedgerRead;
  paginationParams: Record<string, string>;
}) {
  const filtersActive = Boolean(
    query.from ||
      query.to ||
      query.baseId ||
      query.equipmentTypeId ||
      query.kind,
  );
  const beyondEnd = query.page > 1 && read.rows.length === 0 && read.total > 0;

  return (
    <DataTableShell
      footer={
        <PaginationFooter
          basePath="/inventory/ledger"
          params={paginationParams}
          page={query.page}
          pageSize={query.pageSize}
          total={read.total}
          itemLabel="movements"
        />
      }
      emptyState={
        read.rows.length === 0 ? (
          <MovementEmptyState
            beyondEnd={beyondEnd}
            filtersActive={filtersActive}
            paginationParams={paginationParams}
          />
        ) : undefined
      }
    >
      <MovementTable
        rows={read.rows}
        baseNames={read.baseNames}
        equipmentRows={read.equipmentRows}
      />
    </DataTableShell>
  );
}

export default async function InventoryLedgerPage({
  searchParams,
}: LedgerPageProps) {
  const [params, auth] = await Promise.all([searchParams, requirePageAuth()]);
  const { query, filterError } = parseLedgerQuery(params);

  const bases = loadBaseOptions(auth.scope);
  const equipmentOptions = loadEquipmentOptions();
  const canAdjust = hasPermission(auth.user.role, "inventory:adjust");
  const outOfScope = isOutOfScope(auth, query.baseId);
  const read = outOfScope ? emptyLedgerRead() : readLedger(auth, query);
  const paginationParams = paginationParamsFor(query);

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title="Inventory ledger"
        description="Every stock movement, newest recorded first. The ledger is append-only; corrections are new movements."
        actions={
          <LedgerActions
            bases={bases}
            equipmentTypes={equipmentOptions}
            canAdjust={canAdjust}
            defaultBaseId={query.baseId}
            defaultEquipmentTypeId={query.equipmentTypeId}
          />
        }
      />

      <Suspense fallback={<FilterBarFallback />}>
        <InventoryFilterBar
          key={`${query.baseId ?? "all"}-${query.equipmentTypeId ?? "all"}-${query.from ?? ""}-${query.to ?? ""}`}
          variant="ledger"
          bases={bases}
          equipmentTypes={equipmentOptions}
          initial={{
            ...(query.baseId ? { baseId: query.baseId } : {}),
            ...(query.equipmentTypeId
              ? { equipmentTypeId: query.equipmentTypeId }
              : {}),
            ...(query.from ? { from: query.from } : {}),
            ...(query.to ? { to: query.to } : {}),
          }}
          basePath="/inventory/ledger"
        />
      </Suspense>

      <LedgerKindFilter params={paginationParams} activeKind={query.kind} />

      <LedgerAlerts
        filterError={filterError}
        outOfScope={outOfScope}
        readError={read.readError}
      />

      {!outOfScope && !read.readError ? (
        <LedgerResults
          query={query}
          read={read}
          paginationParams={paginationParams}
        />
      ) : null}
    </div>
  );
}
