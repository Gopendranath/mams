import { Inbox, ScrollText } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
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
import { withReadTransaction } from "@/server/db/tx";
import { requirePageAuth } from "@/server/session";
import { getCatalogReader } from "@/server/modules/catalog";
import { listMovements } from "@/server/modules/inventory/repository";
import { ledgerQuerySchema } from "@/server/modules/inventory/schema";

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

export default async function InventoryLedgerPage({
  searchParams,
}: LedgerPageProps) {
  const params = await searchParams;
  const auth = await requirePageAuth();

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
  const query = parsed.success ? parsed.data : ledgerQuerySchema.parse({});
  const filterError = parsed.success
    ? null
    : "Some filters in the address were not valid and were ignored.";

  const bases = loadBaseOptions(auth.scope);
  const equipmentOptions = loadEquipmentOptions();
  const canAdjust = hasPermission(auth.user.role, "inventory:adjust");
  const outOfScope = query.baseId
    ? !inBaseScope(auth.scope, query.baseId)
    : false;

  let rows: Awaited<ReturnType<typeof listMovements>>["rows"] = [];
  let total = 0;
  let baseNames = new Map<string, string>();
  let equipmentRows = new Map<
    string,
    { name: string; unitOfMeasure: string }
  >();
  let readError: string | null = null;

  if (!outOfScope) {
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
      rows = result.page.rows;
      total = result.page.total;
      equipmentRows = new Map(
        [...result.equipment].map(([id, row]) => [
          id,
          { name: row.name, unitOfMeasure: row.unitOfMeasure },
        ]),
      );
      baseNames = result.names;
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      readError = error.message;
    }
  }

  const filtersActive = Boolean(
    query.from ||
      query.to ||
      query.baseId ||
      query.equipmentTypeId ||
      query.kind,
  );
  const beyondEnd = query.page > 1 && rows.length === 0 && total > 0;

  const paginationParams: Record<string, string> = {};
  if (query.from) paginationParams.from = query.from;
  if (query.to) paginationParams.to = query.to;
  if (query.baseId) paginationParams.baseId = query.baseId;
  if (query.equipmentTypeId) {
    paginationParams.equipmentTypeId = query.equipmentTypeId;
  }
  if (query.kind) paginationParams.kind = query.kind;
  if (query.assetId) paginationParams.assetId = query.assetId;
  if (query.pageSize !== 25) paginationParams.pageSize = String(query.pageSize);
  if (query.sort !== "recordedAt") paginationParams.sort = query.sort;
  if (query.order !== "desc") paginationParams.order = query.order;

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title="Inventory ledger"
        description="Every stock movement, newest recorded first. The ledger is append-only; corrections are new movements."
        actions={
          <>
            <Button asChild variant="outline" className="h-11 md:h-9">
              <Link href="/inventory">View balances</Link>
            </Button>
            {canAdjust ? (
              <AdjustmentDialog
                bases={bases}
                equipmentTypes={equipmentOptions}
                defaultBaseId={query.baseId}
                defaultEquipmentTypeId={query.equipmentTypeId}
              />
            ) : null}
          </>
        }
      />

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

      <LedgerKindFilter params={paginationParams} activeKind={query.kind} />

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

      {!outOfScope && !readError ? (
        <DataTableShell
          footer={
            <PaginationFooter
              basePath="/inventory/ledger"
              params={paginationParams}
              page={query.page}
              pageSize={query.pageSize}
              total={total}
              itemLabel="movements"
            />
          }
          emptyState={
            rows.length === 0 ? (
              beyondEnd ? (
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
              ) : (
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
              )
            ) : undefined
          }
        >
          <Table containerLabel="Stock movement ledger">
            <TableCaption className="sr-only">
              Stock movements with business date, kind, equipment, base,
              document reference and signed quantity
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
        </DataTableShell>
      ) : null}
    </div>
  );
}
