import { Inbox, PackageSearch } from "lucide-react";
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
import { PaginationFooter } from "@/components/inventory/pagination-footer";
import { ReconciliationPanel } from "@/components/inventory/reconciliation-panel";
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
import { formatQuantity, formatTimestamp } from "@/lib/format";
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
import { listBalances } from "@/server/modules/inventory/repository";
import { balancesQuerySchema } from "@/server/modules/inventory/schema";

export const metadata: Metadata = { title: "Inventory" };
export const dynamic = "force-dynamic";

const HEADINGS = [
  { label: "Base", numeric: false },
  { label: "Equipment", numeric: false },
  { label: "On hand", numeric: true },
  { label: "Assigned", numeric: true },
  { label: "Available", numeric: true },
  { label: "Updated", numeric: false },
] as const;

type InventoryPageProps = {
  searchParams: Promise<SearchParams>;
};

export default async function InventoryPage({
  searchParams,
}: InventoryPageProps) {
  const params = await searchParams;
  const auth = await requirePageAuth();

  const rawQuery = pickSearchParams(params, [
    "baseId",
    "equipmentTypeId",
    "includeZero",
    "page",
    "pageSize",
  ]);
  const parsed = balancesQuerySchema.safeParse(rawQuery);
  const query = parsed.success ? parsed.data : balancesQuerySchema.parse({});
  const filterError = parsed.success
    ? null
    : "Some filters in the address were not valid and were ignored.";

  const bases = loadBaseOptions(auth.scope);
  const equipmentOptions = loadEquipmentOptions();
  const canAdjust = hasPermission(auth.user.role, "inventory:adjust");
  const canReconcile = hasPermission(auth.user.role, "inventory:reconcile");
  const outOfScope = query.baseId
    ? !inBaseScope(auth.scope, query.baseId)
    : false;

  let rows: Awaited<ReturnType<typeof listBalances>>["rows"] = [];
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
        const page = listBalances(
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
    query.baseId || query.equipmentTypeId || query.includeZero,
  );
  const beyondEnd = query.page > 1 && rows.length === 0 && total > 0;
  const paginationParams: Record<string, string> = {};
  if (query.baseId) paginationParams.baseId = query.baseId;
  if (query.equipmentTypeId) {
    paginationParams.equipmentTypeId = query.equipmentTypeId;
  }
  if (query.includeZero) paginationParams.includeZero = "true";
  if (query.pageSize !== 25) paginationParams.pageSize = String(query.pageSize);

  const ledgerHref = withQuery("/inventory/ledger", {
    ...(query.baseId ? { baseId: query.baseId } : {}),
    ...(query.equipmentTypeId
      ? { equipmentTypeId: query.equipmentTypeId }
      : {}),
  });

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title="Inventory"
        description="On-hand, assigned and available stock by base and equipment. On-hand is assigned plus available."
        actions={
          <>
            <Button asChild variant="outline" className="h-11 md:h-9">
              <Link href={ledgerHref}>View ledger</Link>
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

      {!canAdjust ? (
        <p className="text-xs text-ink-muted">
          Adjustments and reconciliation are Admin-only. You can read every base
          in your scope.
        </p>
      ) : null}

      <InventoryFilterBar
        key={`${query.baseId ?? "all"}-${query.equipmentTypeId ?? "all"}-${String(query.includeZero)}`}
        variant="balances"
        bases={bases}
        equipmentTypes={equipmentOptions}
        initial={{
          ...(query.baseId ? { baseId: query.baseId } : {}),
          ...(query.equipmentTypeId
            ? { equipmentTypeId: query.equipmentTypeId }
            : {}),
          includeZero: query.includeZero,
        }}
        basePath="/inventory"
      />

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
              <Link href="/inventory">Clear filters</Link>
            </Button>
          </div>
        </Alert>
      ) : null}

      {readError ? (
        <Alert variant="destructive">
          <AlertTitle>Could not read balances</AlertTitle>
          <AlertDescription>{readError}</AlertDescription>
        </Alert>
      ) : null}

      {!outOfScope && !readError ? (
        <DataTableShell
          footer={
            <PaginationFooter
              basePath="/inventory"
              params={paginationParams}
              page={query.page}
              pageSize={query.pageSize}
              total={total}
              itemLabel="balances"
            />
          }
          emptyState={
            rows.length === 0 ? (
              beyondEnd ? (
                <EmptyState
                  headingLevel={3}
                  icon={PackageSearch}
                  title="This page is past the last balance"
                  description="The list changed or the page number is too high."
                  action={
                    <Button asChild variant="outline">
                      <Link
                        href={withQuery("/inventory", {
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
                      ? "No balances match these filters"
                      : "No stock recorded yet"
                  }
                  description={
                    filtersActive
                      ? "Try another base or equipment type, or include zero balances."
                      : "Balances appear after the first purchase, transfer, assignment or adjustment."
                  }
                  action={
                    filtersActive ? (
                      <Button asChild variant="outline">
                        <Link href="/inventory">Clear filters</Link>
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
          <Table containerLabel="Inventory balances">
            <TableCaption className="sr-only">
              On-hand, assigned and available quantity per base and equipment
              type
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
                  <TableRow
                    key={`${row.baseId}-${row.equipmentTypeId}`}
                    className="border-line"
                  >
                    <TableCell className="px-4 py-3 font-medium text-ink">
                      {baseNames.get(row.baseId) ?? row.baseId}
                    </TableCell>
                    <TableCell className="px-4 py-3">
                      <p className="text-ink">
                        {equipment?.name ?? row.equipmentTypeId}
                      </p>
                      <p className="text-xs text-ink-muted">
                        {equipment?.unitOfMeasure ?? "unit"}
                      </p>
                    </TableCell>
                    <TableCell className="px-4 py-3 text-right font-mono text-mono tabular-nums">
                      {formatQuantity(row.onHandQty)}
                    </TableCell>
                    <TableCell className="px-4 py-3 text-right font-mono text-mono tabular-nums">
                      {formatQuantity(row.assignedQty)}
                    </TableCell>
                    <TableCell className="px-4 py-3 text-right font-mono text-mono tabular-nums">
                      {formatQuantity(row.onHandQty - row.assignedQty)}
                    </TableCell>
                    <TableCell className="px-4 py-3 text-xs text-ink-muted">
                      {formatTimestamp(row.updatedAt)}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </DataTableShell>
      ) : null}

      {canReconcile ? <ReconciliationPanel /> : null}
    </div>
  );
}
