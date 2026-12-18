import { MinusCircle, SearchX } from "lucide-react";
import Link from "next/link";
import { DataTableShell } from "@/components/domain/data-table-shell";
import { EmptyState } from "@/components/domain/empty-state";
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
import { formatBusinessDate, formatQuantity, pluralize } from "./format";
import { PaginationFooter } from "./pagination-footer";
import type { ExpenditureRowView } from "./types";

type ExpendituresListProps = {
  rows: ExpenditureRowView[];
  canCreate: boolean;
  filtered: boolean;
  pagination: {
    path: string;
    params: Record<string, string | undefined>;
    page: number;
    pageSize: number;
    total: number;
  };
};

/**
 * Expenditure ledger. Expenditures are terminal documents, so rows carry no
 * status chip: the date, reason, line count and quantity are the record.
 */
export function ExpendituresList({
  rows,
  canCreate,
  filtered,
  pagination,
}: ExpendituresListProps) {
  return (
    <DataTableShell
      footer={
        rows.length > 0 ? (
          <PaginationFooter
            {...pagination}
            itemLabel={pagination.total === 1 ? "expenditure" : "expenditures"}
          />
        ) : undefined
      }
      emptyState={
        rows.length === 0 ? (
          filtered ? (
            <EmptyState
              headingLevel={3}
              icon={SearchX}
              title="No expenditures match"
              description="Adjust the filters or clear them to see the full ledger."
              action={
                <Button asChild variant="outline">
                  <Link href="/expenditures">Clear filters</Link>
                </Button>
              }
            />
          ) : (
            <EmptyState
              headingLevel={3}
              icon={MinusCircle}
              title="No expenditures yet"
              description="Permanent consumption is recorded with a reason, so every removed unit stays traceable."
              action={
                canCreate ? (
                  <Button asChild>
                    <Link href="/expenditures/new">Record expenditure</Link>
                  </Button>
                ) : (
                  <Button asChild variant="outline">
                    <Link href="/inventory">View inventory</Link>
                  </Button>
                )
              }
            />
          )
        ) : undefined
      }
    >
      <div className="hidden md:block">
        <Table containerLabel="Expenditures">
          <TableCaption className="sr-only">
            Expenditures with date, reason, base, line count and total quantity
          </TableCaption>
          <TableHeader className="sticky top-0 z-10 bg-surface-sunken">
            <TableRow className="border-line hover:bg-transparent">
              <TableHead scope="col" className="px-4 text-label uppercase">
                Date
              </TableHead>
              <TableHead scope="col" className="px-4 text-label uppercase">
                Reason
              </TableHead>
              <TableHead scope="col" className="px-4 text-label uppercase">
                Base
              </TableHead>
              <TableHead
                scope="col"
                className="px-4 text-right text-label uppercase"
              >
                Lines
              </TableHead>
              <TableHead
                scope="col"
                className="px-4 text-right text-label uppercase"
              >
                Quantity
              </TableHead>
              <TableHead scope="col" className="px-4 text-label uppercase">
                Recorded
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.id} className="border-line">
                <TableCell className="px-4 py-3">
                  <time
                    dateTime={row.expendedAt}
                    className="font-mono text-mono text-ink"
                  >
                    {formatBusinessDate(row.expendedAt)}
                  </time>
                </TableCell>
                <TableCell className="max-w-72 px-4 py-3">
                  <span className="block truncate text-ink" title={row.reason}>
                    {row.reason}
                  </span>
                </TableCell>
                <TableCell className="px-4 py-3 text-ink-secondary">
                  {row.baseName}
                </TableCell>
                <TableCell className="px-4 py-3 text-right font-mono tabular-nums">
                  {formatQuantity(row.itemCount)}
                </TableCell>
                <TableCell className="px-4 py-3 text-right font-mono tabular-nums">
                  {formatQuantity(row.totalQuantity)}
                </TableCell>
                <TableCell className="px-4 py-3">
                  <time
                    dateTime={row.createdAt}
                    className="font-mono text-xs text-ink-muted"
                  >
                    {formatBusinessDate(row.createdAt.slice(0, 10))}
                  </time>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <ul className="divide-y divide-line md:hidden">
        {rows.map((row) => (
          <li key={row.id} className="flex flex-col gap-2 px-4 py-3">
            <div className="flex items-start justify-between gap-3">
              <p className="min-w-0 font-medium text-ink">{row.reason}</p>
              <time
                dateTime={row.expendedAt}
                className="shrink-0 font-mono text-xs text-ink-secondary"
              >
                {formatBusinessDate(row.expendedAt)}
              </time>
            </div>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
              <div className="flex items-baseline justify-between gap-2">
                <dt className="text-ink-muted">Base</dt>
                <dd className="truncate text-ink-secondary">{row.baseName}</dd>
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <dt className="text-ink-muted">Quantity</dt>
                <dd className="font-mono tabular-nums text-ink-secondary">
                  {formatQuantity(row.totalQuantity)}
                </dd>
              </div>
            </dl>
            <p className="text-xs text-ink-muted">
              {pluralize(row.itemCount, "line")} recorded
            </p>
          </li>
        ))}
      </ul>
    </DataTableShell>
  );
}
