import { ArrowLeftRight, ArrowRight, ChevronRight, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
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
import type { TransferSummaryPage } from "@/server/modules/transfers/types";
import { requirePageAuth } from "@/server/session";
import {
  hasActiveTransferFilters,
  parseTransferListQuery,
  transferListHref,
} from "./_lib/search-params";
import { listScopedBases, listTransfers, loadScopedBase } from "./_lib/data";

export const metadata: Metadata = { title: "Transfers" };

export default async function TransfersPage({
  searchParams,
}: PageProps<"/transfers">) {
  const ctx = await requirePageAuth();
  if (!hasPermission(ctx.user.role, "transfer:read")) {
    return <AccessRestricted />;
  }

  const raw = await searchParams;
  const query = parseTransferListQuery(raw);
  let bases = listScopedBases(ctx);
  // A base filter may name an inactive base that is still in scope; keep it
  // visible in the picker instead of pretending the filter is invalid.
  if (query.baseId && !bases.some((base) => base.id === query.baseId)) {
    const extra = loadScopedBase(ctx, query.baseId);
    if (extra) bases = [...bases, extra];
  }
  const baseFilterUnavailable =
    query.baseId !== undefined &&
    !bases.some((base) => base.id === query.baseId);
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

  if (baseFilterUnavailable) {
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

  let transfers: TransferSummaryPage;
  try {
    transfers = listTransfers(ctx, query);
  } catch (error) {
    if (error instanceof NotFoundError) {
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
    throw error;
  }

  const { items, meta } = transfers;
  const pageOutOfRange = meta.total > 0 && items.length === 0;

  return (
    <div className="flex flex-col gap-6">
      {pageHeader}
      {filterBar}

      {meta.total > 0 ? (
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
      ) : null}

      {items.length === 0 ? (
        <div className="rounded-xl bg-card p-6 shadow-card">
          <EmptyState
            icon={ArrowLeftRight}
            title={
              pageOutOfRange
                ? "No transfers on this page"
                : hasFilters
                  ? "No transfers match"
                  : "No transfers yet"
            }
            description={
              pageOutOfRange
                ? "The page number is past the end of the filtered list."
                : hasFilters
                  ? "Try a wider date range, another status or a different base."
                  : canCreate
                    ? "Create a draft to move stock between bases. Nothing leaves a base until you dispatch it."
                    : "Transfers you can see will appear here."
            }
            action={
              pageOutOfRange ? (
                <Button asChild variant="outline">
                  <Link href={transferListHref({ ...query, page: 1 })}>
                    Back to the first page
                  </Link>
                </Button>
              ) : hasFilters ? (
                <Button asChild variant="outline">
                  <Link href="/transfers">Clear filters</Link>
                </Button>
              ) : (
                newTransferAction
              )
            }
          />
        </div>
      ) : (
        <>
          <TransferListCards transfers={items} />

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
                        {transfer.sourceBase.name} to{" "}
                        {transfer.destinationBase.name}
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

          <div className="md:hidden">
            <TransferPagination query={query} meta={meta} />
          </div>
        </>
      )}
    </div>
  );
}
