import { ArrowLeftRight, ArrowRight, ChevronRight, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { DataTableShell } from "@/components/domain/data-table-shell";
import { EmptyState } from "@/components/domain/empty-state";
import { PageHeader } from "@/components/domain/page-header";
import { StatusChip } from "@/components/domain/status-chip";
import { AccessRestricted } from "@/components/transfers/access-restricted";
import {
  formatBusinessDate,
  formatQuantity,
  pluralize,
  shortId,
} from "@/components/transfers/format";
import { TransferListCards } from "@/components/transfers/transfer-list-cards";
import { TransferListFilters } from "@/components/transfers/transfer-list-filters";
import { TransferPagination } from "@/components/transfers/transfer-pagination";
import type { BaseOption } from "@/components/transfers/types";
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
import { NotFoundError } from "@/lib/errors";
import { hasPermission } from "@/server/authorization/permissions";
import type { AuthContext } from "@/server/authorization/types";
import type { TransferSummaryPage } from "@/server/modules/transfers/types";
import { requirePageAuth } from "@/server/session";
import {
  hasActiveTransferFilters,
  parseTransferListQuery,
  type TransferListQuery,
  transferListHref,
} from "./_lib/search-params";
import { listScopedBases, listTransfers, loadScopedBase } from "./_lib/data";

export const metadata: Metadata = { title: "Transfers" };

/**
 * Scoped bases for the filter picker. A base filter may name an inactive base
 * that is still in scope; keep it visible instead of pretending the filter is
 * invalid.
 */
function resolveBases(
  ctx: AuthContext,
  baseId: string | undefined,
): BaseOption[] {
  const bases = listScopedBases(ctx);
  if (!baseId || bases.some((base) => base.id === baseId)) return bases;
  const extra = loadScopedBase(ctx, baseId);
  return extra ? [...bases, extra] : bases;
}

function isBaseFilterUnavailable(
  bases: BaseOption[],
  baseId: string | undefined,
): boolean {
  return baseId !== undefined && !bases.some((base) => base.id === baseId);
}

/** Null means the filtered base is missing or out of scope (404). */
function loadTransfersPage(
  ctx: AuthContext,
  query: TransferListQuery,
): TransferSummaryPage | null {
  try {
    return listTransfers(ctx, query);
  } catch (error) {
    if (error instanceof NotFoundError) return null;
    throw error;
  }
}

type BaseFilterUnavailableProps = {
  pageHeader: ReactNode;
  filterBar: ReactNode;
};

function BaseFilterUnavailable({
  pageHeader,
  filterBar,
}: BaseFilterUnavailableProps) {
  return (
    <div className="flex flex-col gap-6">
      {pageHeader}
      {filterBar}
      <div className="rounded-xl bg-card p-6 shadow-card">
        <EmptyState
          icon={ArrowLeftRight}
          title="Base filter unavailable"
          description="That base is not in your scope, so it cannot be used as a filter."
          action={
            <Button asChild variant="outline">
              <Link href="/transfers">Clear filters</Link>
            </Button>
          }
        />
      </div>
    </div>
  );
}

function TransferSummaryLine({ meta }: { meta: TransferSummaryPage["meta"] }) {
  if (meta.total <= 0) return null;

  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-muted">
      <span>
        <span className="font-mono tabular-nums text-ink-secondary">
          {formatQuantity(meta.total)}
        </span>{" "}
        {pluralize(meta.total, "transfer")}
      </span>
      <span aria-hidden="true">·</span>
      <span>
        <span className="font-mono tabular-nums text-ink-secondary">
          {formatQuantity(meta.inTransitQuantity)}
        </span>{" "}
        {pluralize(meta.inTransitQuantity, "unit")} in transit
      </span>
    </p>
  );
}

function emptyTitle(pageOutOfRange: boolean, hasFilters: boolean): string {
  if (pageOutOfRange) return "No transfers on this page";
  return hasFilters ? "No transfers match" : "No transfers yet";
}

function emptyDescription(
  pageOutOfRange: boolean,
  hasFilters: boolean,
  canCreate: boolean,
): string {
  if (pageOutOfRange)
    return "The page number is past the end of the filtered list.";
  if (hasFilters) {
    return "Try a wider date range, another status or a different base.";
  }
  return canCreate
    ? "Create a draft to move stock between bases. Nothing leaves a base until you dispatch it."
    : "Transfers you can see will appear here.";
}

type TransfersEmptyActionProps = {
  pageOutOfRange: boolean;
  hasFilters: boolean;
  query: TransferListQuery;
  newTransferAction: ReactNode;
};

function TransfersEmptyAction({
  pageOutOfRange,
  hasFilters,
  query,
  newTransferAction,
}: TransfersEmptyActionProps) {
  if (pageOutOfRange) {
    return (
      <Button asChild variant="outline">
        <Link href={transferListHref({ ...query, page: 1 })}>
          Back to the first page
        </Link>
      </Button>
    );
  }

  if (hasFilters) {
    return (
      <Button asChild variant="outline">
        <Link href="/transfers">Clear filters</Link>
      </Button>
    );
  }

  return newTransferAction;
}

type TransfersEmptyStateProps = TransfersEmptyActionProps & {
  canCreate: boolean;
};

function TransfersEmptyState({
  pageOutOfRange,
  hasFilters,
  canCreate,
  query,
  newTransferAction,
}: TransfersEmptyStateProps) {
  return (
    <div className="rounded-xl bg-card p-6 shadow-card">
      <EmptyState
        icon={ArrowLeftRight}
        title={emptyTitle(pageOutOfRange, hasFilters)}
        description={emptyDescription(pageOutOfRange, hasFilters, canCreate)}
        action={
          <TransfersEmptyAction
            pageOutOfRange={pageOutOfRange}
            hasFilters={hasFilters}
            query={query}
            newTransferAction={newTransferAction}
          />
        }
      />
    </div>
  );
}

type TransfersTableProps = {
  items: TransferSummaryPage["items"];
  meta: TransferSummaryPage["meta"];
  query: TransferListQuery;
};

function TransfersTable({ items, meta, query }: TransfersTableProps) {
  return (
    <DataTableShell
      className="hidden md:block"
      footer={<TransferPagination query={query} meta={meta} />}
    >
      <Table containerLabel="Transfers">
        <TableCaption className="sr-only">
          Transfers from the ledger, one row per document
        </TableCaption>
        <TableHeader className="bg-surface-sunken">
          <TableRow className="border-line hover:bg-transparent">
            <TableHead className="h-10 px-4 text-label font-semibold uppercase text-ink-secondary">
              Reference
            </TableHead>
            <TableHead className="h-10 px-4 text-label font-semibold uppercase text-ink-secondary">
              Route
            </TableHead>
            <TableHead className="h-10 px-4 text-label font-semibold uppercase text-ink-secondary">
              Status
            </TableHead>
            <TableHead className="h-10 px-4 text-right text-label font-semibold uppercase text-ink-secondary">
              Items
            </TableHead>
            <TableHead className="h-10 px-4 text-right text-label font-semibold uppercase text-ink-secondary">
              Quantity
            </TableHead>
            <TableHead className="h-10 px-4 text-right text-label font-semibold uppercase text-ink-secondary">
              In transit
            </TableHead>
            <TableHead className="h-10 px-4 text-label font-semibold uppercase text-ink-secondary">
              Dispatched
            </TableHead>
            <TableHead className="h-10 px-4">
              <span className="sr-only">Open</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((transfer) => (
            <TableRow
              key={transfer.id}
              className="border-line hover:bg-field-soft/40"
            >
              <TableCell className="px-4 py-3 align-top">
                <Link
                  href={`/transfers/${transfer.id}`}
                  className="font-mono text-mono text-field underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  {shortId(transfer.id)}
                </Link>
                <p className="mt-0.5 text-xs text-ink-muted">
                  {formatBusinessDate(transfer.createdAt.slice(0, 10))}
                </p>
              </TableCell>
              <TableCell className="px-4 py-3 align-top">
                <span className="flex items-center gap-1.5 text-sm text-ink">
                  <span className="font-mono text-mono">
                    {transfer.sourceBase.code}
                  </span>
                  <ArrowRight
                    className="size-3.5 text-ink-muted"
                    aria-hidden="true"
                  />
                  <span className="font-mono text-mono">
                    {transfer.destinationBase.code}
                  </span>
                </span>
                <p className="mt-0.5 text-xs text-ink-muted">
                  {transfer.sourceBase.name} to {transfer.destinationBase.name}
                </p>
              </TableCell>
              <TableCell className="px-4 py-3 align-top">
                <StatusChip kind="transfer" status={transfer.status} />
              </TableCell>
              <TableCell className="px-4 py-3 text-right align-top font-mono text-mono tabular-nums">
                {formatQuantity(transfer.itemCount)}
              </TableCell>
              <TableCell className="px-4 py-3 text-right align-top font-mono text-mono tabular-nums">
                {formatQuantity(transfer.totalQuantity)}
              </TableCell>
              <TableCell className="px-4 py-3 text-right align-top font-mono text-mono tabular-nums">
                <span
                  className={
                    transfer.inTransitQuantity > 0
                      ? "text-warn"
                      : "text-ink-muted"
                  }
                >
                  {formatQuantity(transfer.inTransitQuantity)}
                </span>
              </TableCell>
              <TableCell className="px-4 py-3 align-top">
                <span className="font-mono text-mono tabular-nums text-ink-secondary">
                  {transfer.dispatchDate
                    ? formatBusinessDate(transfer.dispatchDate)
                    : "Not yet"}
                </span>
              </TableCell>
              <TableCell className="px-4 py-3 text-right align-top">
                <Button
                  asChild
                  variant="ghost"
                  size="icon-sm"
                  className="text-ink-muted"
                >
                  <Link
                    href={`/transfers/${transfer.id}`}
                    aria-label={`Open transfer ${shortId(transfer.id)}`}
                  >
                    <ChevronRight aria-hidden="true" />
                  </Link>
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </DataTableShell>
  );
}

export default async function TransfersPage({
  searchParams,
}: PageProps<"/transfers">) {
  const ctx = await requirePageAuth();
  if (!hasPermission(ctx.user.role, "transfer:read")) {
    return <AccessRestricted />;
  }

  const query = parseTransferListQuery(await searchParams);
  const bases = resolveBases(ctx, query.baseId);
  const canCreate = hasPermission(ctx.user.role, "transfer:create");
  const hasFilters = hasActiveTransferFilters(query);

  const newTransferAction = canCreate ? (
    <Button asChild>
      <Link href="/transfers/new">
        <Plus aria-hidden="true" />
        New transfer
      </Link>
    </Button>
  ) : undefined;

  const pageHeader = (
    <PageHeader
      title="Transfers"
      description="Dispatch and receipt between bases, with the in-transit gap visible."
      actions={newTransferAction}
    />
  );

  const filterBar = (
    <TransferListFilters
      key={transferListHref(query)}
      bases={bases}
      query={query}
    />
  );

  if (isBaseFilterUnavailable(bases, query.baseId)) {
    return (
      <BaseFilterUnavailable pageHeader={pageHeader} filterBar={filterBar} />
    );
  }

  const transfers = loadTransfersPage(ctx, query);
  if (!transfers) {
    return (
      <BaseFilterUnavailable pageHeader={pageHeader} filterBar={filterBar} />
    );
  }

  const { items, meta } = transfers;
  const pageOutOfRange = meta.total > 0 && items.length === 0;

  return (
    <div className="flex flex-col gap-6">
      {pageHeader}
      {filterBar}

      <TransferSummaryLine meta={meta} />

      {items.length === 0 ? (
        <TransfersEmptyState
          pageOutOfRange={pageOutOfRange}
          hasFilters={hasFilters}
          canCreate={canCreate}
          query={query}
          newTransferAction={newTransferAction}
        />
      ) : (
        <>
          <TransferListCards transfers={items} />

          <TransfersTable items={items} meta={meta} query={query} />

          <div className="md:hidden">
            <TransferPagination query={query} meta={meta} />
          </div>
        </>
      )}
    </div>
  );
}
