import { ChevronRight } from "lucide-react";
import Link from "next/link";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { PurchaseSummaryDto } from "@/server/modules/purchases/types";
import { formatDay, formatInstant, formatQuantity, shortId } from "./format";
import { PurchaseStatusChip } from "./purchase-status";

function purchaseLabel(purchase: PurchaseSummaryDto): string {
  return purchase.reference ?? `Purchase ${shortId(purchase.id)}`;
}

function lineCountLabel(count: number): string {
  return `${count} line${count === 1 ? "" : "s"}`;
}

const HEAD_CLASSES = "h-10 px-4 text-label font-semibold uppercase";

/**
 * Purchase history. A semantic table on desktop; stacked record cards below
 * 768px (DESIGN.md "Responsive behaviour"), each card one whole link.
 */
export function PurchaseTable({ rows }: { rows: PurchaseSummaryDto[] }) {
  return (
    <>
      <div className="hidden md:block">
        <Table containerLabel="Purchases">
          <TableCaption className="sr-only">
            Purchase documents, newest first
          </TableCaption>
          <TableHeader className="bg-surface-sunken">
            <TableRow className="border-line hover:bg-transparent">
              <TableHead scope="col" className={HEAD_CLASSES}>
                Purchase
              </TableHead>
              <TableHead scope="col" className={HEAD_CLASSES}>
                Date
              </TableHead>
              <TableHead scope="col" className={HEAD_CLASSES}>
                Base
              </TableHead>
              <TableHead scope="col" className={HEAD_CLASSES}>
                Status
              </TableHead>
              <TableHead scope="col" className={`${HEAD_CLASSES} text-right`}>
                Lines
              </TableHead>
              <TableHead scope="col" className={`${HEAD_CLASSES} text-right`}>
                Total qty
              </TableHead>
              <TableHead
                scope="col"
                className={`${HEAD_CLASSES} hidden lg:table-cell`}
              >
                Recorded
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((purchase) => (
              <TableRow
                key={purchase.id}
                className="border-line hover:bg-field-soft/40"
              >
                <TableCell className="px-4">
                  <Link
                    href={`/purchases/${purchase.id}`}
                    className="font-medium text-ink underline-offset-4 hover:underline focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                  >
                    {purchaseLabel(purchase)}
                  </Link>
                </TableCell>
                <TableCell className="px-4 font-mono text-mono text-ink-secondary">
                  {formatDay(purchase.purchaseDate)}
                </TableCell>
                <TableCell className="px-4 font-mono text-mono text-ink-secondary">
                  {purchase.baseCode}
                </TableCell>
                <TableCell className="px-4">
                  <PurchaseStatusChip status={purchase.status} />
                </TableCell>
                <TableCell className="px-4 text-right font-mono text-mono tabular-nums text-ink">
                  {purchase.lineCount}
                </TableCell>
                <TableCell className="px-4 text-right font-mono text-mono tabular-nums text-ink">
                  {formatQuantity(purchase.totalQuantity)}
                </TableCell>
                <TableCell className="hidden px-4 font-mono text-mono text-ink-muted lg:table-cell">
                  {formatInstant(purchase.recordedAt)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <ul className="divide-y divide-line md:hidden">
        {rows.map((purchase) => (
          <li key={purchase.id}>
            <Link
              href={`/purchases/${purchase.id}`}
              className="flex min-h-11 flex-col gap-1.5 px-4 py-3 transition-colors hover:bg-field-soft/40 focus-visible:bg-field-soft/40 focus-visible:outline-none"
            >
              <span className="flex items-start justify-between gap-3">
                <span className="min-w-0 truncate text-sm font-medium text-ink">
                  {purchaseLabel(purchase)}
                </span>
                <PurchaseStatusChip status={purchase.status} />
              </span>
              <span className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-xs text-ink-muted">
                <span className="font-mono">
                  {formatDay(purchase.purchaseDate)} · {purchase.baseCode}
                </span>
                <span className="flex items-center gap-1 font-mono tabular-nums">
                  {lineCountLabel(purchase.lineCount)} ·{" "}
                  {formatQuantity(purchase.totalQuantity)}
                  <ChevronRight
                    className="size-4 text-ink-muted"
                    aria-hidden="true"
                  />
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
