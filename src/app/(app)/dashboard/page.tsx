import { Inbox } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { DataTableShell } from "@/components/domain/data-table-shell";
import { EmptyState } from "@/components/domain/empty-state";
import { KpiTile } from "@/components/domain/kpi-tile";
import { PageHeader } from "@/components/domain/page-header";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCaption,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Dashboard" };

const LEDGER_COLUMNS = [
  "Date",
  "Reference",
  "Movement",
  "Equipment",
  "Base",
  "Quantity",
] as const;

export default function DashboardPage() {
  return (
    <div className="flex flex-col gap-8 md:gap-10">
      <PageHeader
        title="Overview"
        description="Stock position across your bases, with the latest ledger entries."
        actions={
          <Button asChild>
            <Link href="/purchases">Record purchase</Link>
          </Button>
        }
      />

      <section aria-labelledby="stock-position" className="space-y-4">
        <h2 id="stock-position" className="text-title font-semibold text-ink">
          Stock position
        </h2>
        <div className="grid gap-4 md:grid-cols-3 xl:grid-cols-[1.5fr_1fr_1fr_1fr]">
          <KpiTile
            emphasis
            className="md:col-span-3 xl:col-span-1"
            label="On hand"
            value="0"
            unit="units"
            context="Across all bases"
            href="/inventory"
          />
          <KpiTile
            label="Available"
            value="0"
            unit="units"
            context="Ready to assign"
            href="/inventory?state=available"
          />
          <KpiTile
            label="Assigned"
            value="0"
            unit="units"
            context="In the field"
            href="/assignments"
          />
          <KpiTile
            label="In transit"
            value="0"
            unit="units"
            context="Awaiting receipt"
            href="/transfers?status=DISPATCHED"
          />
        </div>
      </section>

      <section aria-labelledby="recent-movements" className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2
            id="recent-movements"
            className="text-title font-semibold text-ink"
          >
            Recent movements
          </h2>
          <Button asChild variant="ghost" size="sm">
            <Link href="/audit">Open audit log</Link>
          </Button>
        </div>
        <DataTableShell
          emptyState={
            <EmptyState
              headingLevel={3}
              icon={Inbox}
              title="No movements yet"
              description="Purchases, transfers, assignments and expenditures appear here as they are recorded."
              action={
                <Button asChild variant="outline">
                  <Link href="/inventory">View inventory</Link>
                </Button>
              }
            />
          }
        >
          <Table containerLabel="Recent stock movements">
            <TableCaption className="sr-only">
              Recent stock movements
            </TableCaption>
            <TableHeader className="bg-surface-sunken">
              <TableRow className="border-line hover:bg-transparent">
                {LEDGER_COLUMNS.map((column) => (
                  <TableHead
                    key={column}
                    scope="col"
                    className={cn(
                      "h-10 px-4 text-label font-semibold uppercase text-ink-secondary",
                      column === "Quantity" && "text-right",
                    )}
                  >
                    {column}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody />
          </Table>
        </DataTableShell>
      </section>
    </div>
  );
}
