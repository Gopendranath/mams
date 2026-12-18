import { ClipboardList, SearchX } from "lucide-react";
import Link from "next/link";
import { DataTableShell } from "@/components/domain/data-table-shell";
import { EmptyState } from "@/components/domain/empty-state";
import { StatusChip } from "@/components/domain/status-chip";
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
import type { AssignmentRowView } from "./types";

type AssignmentsListProps = {
  rows: AssignmentRowView[];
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

const NUMERIC_HEAD = "text-right";

/**
 * Assignments ledger: a compact table on desktop, stacked record cards on
 * narrow screens. Status is a text chip, never colour alone; every figure is
 * tabular mono.
 */
export function AssignmentsList({
  rows,
  canCreate,
  filtered,
  pagination,
}: AssignmentsListProps) {
  return (
    <DataTableShell
      footer={
        rows.length > 0 ? (
          <PaginationFooter
            {...pagination}
            itemLabel={pagination.total === 1 ? "assignment" : "assignments"}
          />
        ) : undefined
      }
      emptyState={
        rows.length === 0 ? (
          filtered ? (
            <EmptyState
              headingLevel={3}
              icon={SearchX}
              title="No assignments match"
              description="Adjust the filters or clear them to see the full ledger."
              action={
                <Button asChild variant="outline">
                  <Link href="/assignments">Clear filters</Link>
                </Button>
              }
            />
          ) : (
            <EmptyState
              headingLevel={3}
              icon={ClipboardList}
              title="No assignments yet"
              description="Assign kit to a person and its return history appears here, line by line."
              action={
                canCreate ? (
                  <Button asChild>
                    <Link href="/assignments/new">Assign equipment</Link>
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
        <Table containerLabel="Assignments">
          <TableCaption className="sr-only">
            Assignments with assignee, base, item count, outstanding quantity
            and status
          </TableCaption>
          <TableHeader className="sticky top-0 z-10 bg-surface-sunken">
            <TableRow className="border-line hover:bg-transparent">
              <TableHead scope="col" className="px-4 text-label uppercase">
                Assignee
              </TableHead>
              <TableHead scope="col" className="px-4 text-label uppercase">
                Base
              </TableHead>
              <TableHead
                scope="col"
                className={`${NUMERIC_HEAD} px-4 text-label uppercase`}
              >
                Items
              </TableHead>
              <TableHead
                scope="col"
                className={`${NUMERIC_HEAD} px-4 text-label uppercase`}
              >
                Outstanding
              </TableHead>
              <TableHead scope="col" className="px-4 text-label uppercase">
                Status
              </TableHead>
              <TableHead scope="col" className="px-4 text-label uppercase">
                Assigned
              </TableHead>
              <TableHead scope="col" className="px-4">
                <span className="sr-only">Open</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.id} className="border-line">
                <TableCell className="px-4 py-3">
                  <Link
                    href={`/assignments/${row.id}`}
                    className="font-medium text-ink underline-offset-4 hover:text-field hover:underline"
                  >
                    {row.assigneeName}
                  </Link>
                  <span className="block font-mono text-xs text-ink-muted">
                    {row.serviceNumber}
                  </span>
                </TableCell>
                <TableCell className="px-4 py-3 text-ink-secondary">
                  {row.baseName}
                </TableCell>
                <TableCell className="px-4 py-3 text-right font-mono tabular-nums">
                  {formatQuantity(row.itemCount)}
                </TableCell>
                <TableCell className="px-4 py-3 text-right font-mono tabular-nums">
                  {formatQuantity(row.outstandingQty)}
                </TableCell>
                <TableCell className="px-4 py-3">
                  <StatusChip kind="assignment" status={row.status} />
                </TableCell>
                <TableCell className="px-4 py-3">
                  <time
                    dateTime={row.assignedAt}
                    className="font-mono text-mono text-ink-secondary"
                  >
                    {formatBusinessDate(row.assignedAt)}
                  </time>
                </TableCell>
                <TableCell className="px-4 py-3 text-right">
                  <Button asChild variant="ghost" size="sm">
                    <Link
                      href={`/assignments/${row.id}`}
                      aria-label={`Open assignment for ${row.assigneeName}`}
                    >
                      View
                    </Link>
                  </Button>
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
              <div className="min-w-0">
                <Link
                  href={`/assignments/${row.id}`}
                  className="inline-flex min-h-11 items-center font-medium text-ink underline-offset-4 hover:text-field hover:underline"
                >
                  {row.assigneeName}
                </Link>
                <p className="font-mono text-xs text-ink-muted">
                  {row.serviceNumber}
                </p>
              </div>
              <StatusChip kind="assignment" status={row.status} />
            </div>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
              <div className="flex items-baseline justify-between gap-2">
                <dt className="text-ink-muted">Base</dt>
                <dd className="truncate text-ink-secondary">{row.baseName}</dd>
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <dt className="text-ink-muted">Assigned</dt>
                <dd className="font-mono tabular-nums text-ink-secondary">
                  {formatBusinessDate(row.assignedAt)}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <dt className="text-ink-muted">Items</dt>
                <dd className="font-mono tabular-nums text-ink-secondary">
                  {formatQuantity(row.itemCount)}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <dt className="text-ink-muted">Outstanding</dt>
                <dd className="font-mono tabular-nums text-ink-secondary">
                  {formatQuantity(row.outstandingQty)}
                </dd>
              </div>
            </dl>
            <p className="text-xs text-ink-muted">
              {pluralize(row.itemCount, "line")} ·{" "}
              {pluralize(row.outstandingQty, "unit")} outstanding
            </p>
          </li>
        ))}
      </ul>
    </DataTableShell>
  );
}
