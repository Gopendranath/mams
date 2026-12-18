import { Inbox } from "lucide-react";
import Link from "next/link";
import { DataTableShell } from "@/components/domain/data-table-shell";
import { EmptyState } from "@/components/domain/empty-state";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatQuantity, formatSignedQuantity } from "@/lib/format";
import { cn } from "@/lib/utils";
import type {
  DashboardPeriod,
  NetMovementRow,
} from "@/server/modules/dashboard/types";

const COLUMNS = [
  { key: "equipment", label: "Equipment", numeric: false },
  { key: "category", label: "Category", numeric: false },
  { key: "purchases", label: "Purchases", numeric: true },
  { key: "transfersIn", label: "Transfers in", numeric: true },
  { key: "transfersOut", label: "Transfers out", numeric: true },
  { key: "netMovement", label: "Net", numeric: true },
] as const;

type NetMovementTableProps = {
  rows: NetMovementRow[];
  totals: {
    purchases: number;
    transfersIn: number;
    transfersOut: number;
    netMovement: number;
  };
  period: DashboardPeriod;
};

function numericCell(value: number) {
  return (
    <span className="font-mono text-mono tabular-nums">
      {formatQuantity(value)}
    </span>
  );
}

/**
 * Purchases / transfers in / transfers out per equipment type. Expenditures
 * and adjustments are deliberately absent: they are not part of net movement.
 */
export function NetMovementTable({
  rows,
  totals,
  period,
}: NetMovementTableProps) {
  return (
    <DataTableShell
      emptyState={
        rows.length === 0 ? (
          <EmptyState
            headingLevel={3}
            icon={Inbox}
            title="No purchases or transfers in this period"
            description={`Nothing was purchased or transferred between ${period.from} and ${period.to}. Expenditures and adjustments are not part of net movement; the ledger shows them. Widen the dates or clear the filters to see earlier activity.`}
            action={
              <Button asChild variant="outline">
                <Link href="/dashboard">Reset to this month</Link>
              </Button>
            }
          />
        ) : undefined
      }
    >
      <Table containerLabel="Net movement by equipment type">
        <TableCaption className="sr-only">
          Purchases, transfers in and transfers out per equipment type for the
          selected period
        </TableCaption>
        <TableHeader className="bg-surface-sunken">
          <TableRow className="border-line hover:bg-transparent">
            {COLUMNS.map((column) => (
              <TableHead
                key={column.key}
                scope="col"
                className={cn(
                  "h-10 px-4 text-label font-semibold uppercase text-ink-secondary",
                  column.numeric && "text-right",
                )}
              >
                {column.label}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.equipmentTypeId} className="border-line">
              <TableCell className="px-4 py-3">
                <p className="font-medium text-ink">{row.equipmentTypeName}</p>
                <p className="text-xs text-ink-muted">{row.unitOfMeasure}</p>
              </TableCell>
              <TableCell className="px-4 py-3 text-xs uppercase tracking-wide text-ink-muted">
                {row.category}
              </TableCell>
              <TableCell className="px-4 py-3 text-right">
                {numericCell(row.purchases)}
              </TableCell>
              <TableCell className="px-4 py-3 text-right">
                {numericCell(row.transfersIn)}
              </TableCell>
              <TableCell className="px-4 py-3 text-right">
                {numericCell(row.transfersOut)}
              </TableCell>
              <TableCell className="px-4 py-3 text-right">
                <span className="font-mono text-mono font-semibold tabular-nums text-ink">
                  {formatSignedQuantity(row.netMovement)}
                </span>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
        {rows.length > 0 ? (
          <TableFooter className="border-t border-line bg-surface-sunken/60">
            <TableRow className="hover:bg-transparent">
              <TableHead
                scope="row"
                className="px-4 py-3 text-label uppercase text-ink-secondary"
              >
                Total
              </TableHead>
              <TableCell className="px-4 py-3 text-xs text-ink-muted">
                All equipment
              </TableCell>
              <TableCell className="px-4 py-3 text-right">
                {numericCell(totals.purchases)}
              </TableCell>
              <TableCell className="px-4 py-3 text-right">
                {numericCell(totals.transfersIn)}
              </TableCell>
              <TableCell className="px-4 py-3 text-right">
                {numericCell(totals.transfersOut)}
              </TableCell>
              <TableCell className="px-4 py-3 text-right">
                <span className="font-mono text-mono font-semibold tabular-nums text-ink">
                  {formatSignedQuantity(totals.netMovement)}
                </span>
              </TableCell>
            </TableRow>
          </TableFooter>
        ) : null}
      </Table>
    </DataTableShell>
  );
}
