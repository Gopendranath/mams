import { ArrowLeft, History, Package } from "lucide-react";
import Link from "next/link";
import { DataTableShell } from "@/components/domain/data-table-shell";
import { PageHeader } from "@/components/domain/page-header";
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
import type { AssignmentDto } from "@/server/modules/assignments/types";
import { formatBusinessDate, formatQuantity, formatTimestamp } from "./format";
import { ReturnForm } from "./return-form";
import type { BaseOption, EquipmentOption } from "./types";

type AssignmentDetailProps = {
  assignment: AssignmentDto;
  base: BaseOption | undefined;
  equipment: Map<string, EquipmentOption>;
  canReturn: boolean;
};

function equipmentName(
  equipment: Map<string, EquipmentOption>,
  id: string,
): string {
  return equipment.get(id)?.name ?? id;
}

function itemLabel(
  equipment: Map<string, EquipmentOption>,
  item: AssignmentDto["items"][number],
): string {
  const name = equipmentName(equipment, item.equipmentTypeId);
  return item.assetId ? `${name} · ${item.assetId}` : name;
}

/**
 * Assignment record: header, line settlement table, append-only return
 * history and (for permitted roles) the return command.
 */
export function AssignmentDetail({
  assignment,
  base,
  equipment,
  canReturn,
}: AssignmentDetailProps) {
  const baseLabel = base ? `${base.name} (${base.code})` : assignment.baseId;
  const itemsById = new Map(assignment.items.map((item) => [item.id, item]));
  const outstandingItems = assignment.items.filter(
    (item) => item.outstandingQty > 0,
  );
  const canRecordReturn =
    canReturn &&
    assignment.status !== "RETURNED" &&
    outstandingItems.length > 0;
  const returnsNewestFirst = [...assignment.returns].reverse();

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={assignment.assignee.name}
        description={`${assignment.assignee.rank} · ${assignment.assignee.serviceNumber} · ${assignment.assignee.unit}`}
        actions={
          <>
            <StatusChip kind="assignment" status={assignment.status} />
            <Button asChild variant="outline" className="min-h-11 md:min-h-9">
              <Link href="/assignments">
                <ArrowLeft aria-hidden="true" />
                All assignments
              </Link>
            </Button>
          </>
        }
      />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-6">
          <section aria-labelledby="assignment-items-heading">
            <div className="mb-3 flex items-center gap-2">
              <Package aria-hidden="true" className="size-4 text-ink-muted" />
              <h2
                id="assignment-items-heading"
                className="text-title font-semibold text-ink"
              >
                Items
              </h2>
            </div>
            <DataTableShell>
              <div className="hidden md:block">
                <Table containerLabel="Assignment items">
                  <TableCaption className="sr-only">
                    Issued, returned, expended and outstanding quantities per
                    assignment line
                  </TableCaption>
                  <TableHeader className="bg-surface-sunken">
                    <TableRow className="border-line hover:bg-transparent">
                      <TableHead
                        scope="col"
                        className="px-4 text-label uppercase"
                      >
                        Equipment
                      </TableHead>
                      <TableHead
                        scope="col"
                        className="px-4 text-label uppercase"
                      >
                        Asset
                      </TableHead>
                      <TableHead
                        scope="col"
                        className="px-4 text-right text-label uppercase"
                      >
                        Issued
                      </TableHead>
                      <TableHead
                        scope="col"
                        className="px-4 text-right text-label uppercase"
                      >
                        Returned
                      </TableHead>
                      <TableHead
                        scope="col"
                        className="px-4 text-right text-label uppercase"
                      >
                        Expended
                      </TableHead>
                      <TableHead
                        scope="col"
                        className="px-4 text-right text-label uppercase"
                      >
                        Outstanding
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {assignment.items.map((item) => (
                      <TableRow key={item.id} className="border-line">
                        <TableCell className="px-4 py-3 text-ink">
                          {equipmentName(equipment, item.equipmentTypeId)}
                        </TableCell>
                        <TableCell className="max-w-56 px-4 py-3">
                          {item.assetId ? (
                            <span className="block break-all font-mono text-xs text-ink-secondary">
                              {item.assetId}
                            </span>
                          ) : (
                            <span className="text-ink-muted">Quantity</span>
                          )}
                        </TableCell>
                        <TableCell className="px-4 py-3 text-right font-mono tabular-nums">
                          {formatQuantity(item.quantity)}
                        </TableCell>
                        <TableCell className="px-4 py-3 text-right font-mono tabular-nums">
                          {formatQuantity(item.returnedQty)}
                        </TableCell>
                        <TableCell className="px-4 py-3 text-right font-mono tabular-nums">
                          {formatQuantity(item.expendedQty)}
                        </TableCell>
                        <TableCell className="px-4 py-3 text-right font-mono font-medium tabular-nums">
                          {formatQuantity(item.outstandingQty)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              <ul className="divide-y divide-line md:hidden">
                {assignment.items.map((item) => (
                  <li key={item.id} className="space-y-2 px-4 py-3">
                    <div>
                      <p className="font-medium text-ink">
                        {equipmentName(equipment, item.equipmentTypeId)}
                      </p>
                      {item.assetId ? (
                        <p className="break-all font-mono text-xs text-ink-muted">
                          {item.assetId}
                        </p>
                      ) : null}
                    </div>
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                      {[
                        ["Issued", item.quantity],
                        ["Returned", item.returnedQty],
                        ["Expended", item.expendedQty],
                        ["Outstanding", item.outstandingQty],
                      ].map(([label, value]) => (
                        <div
                          key={String(label)}
                          className="flex items-baseline justify-between gap-2"
                        >
                          <dt className="text-ink-muted">{label}</dt>
                          <dd className="font-mono tabular-nums text-ink-secondary">
                            {formatQuantity(Number(value))}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </li>
                ))}
              </ul>
            </DataTableShell>
          </section>

          <section
            aria-labelledby="assignment-history-heading"
            className="rounded-xl bg-card p-4 shadow-card md:p-5"
          >
            <div className="mb-3 flex items-center gap-2">
              <History aria-hidden="true" className="size-4 text-ink-muted" />
              <h2
                id="assignment-history-heading"
                className="text-title font-semibold text-ink"
              >
                Return history
              </h2>
            </div>
            <p className="mb-4 text-xs text-ink-muted">
              Append-only events, newest first. Corrections are recorded as new
              events; nothing here is edited or deleted.
            </p>
            {returnsNewestFirst.length === 0 ? (
              <p className="text-sm text-ink-muted">No returns recorded yet.</p>
            ) : (
              <ol className="space-y-3 border-l border-line pl-4">
                {returnsNewestFirst.map((event) => {
                  const item = itemsById.get(event.assignmentItemId);
                  return (
                    <li key={event.id} className="relative">
                      <span
                        aria-hidden="true"
                        className="absolute top-1.5 -left-[21px] size-2.5 rounded-full border-2 border-card bg-field"
                      />
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <p className="text-sm text-ink">
                          Returned{" "}
                          <span className="font-mono font-medium tabular-nums">
                            {formatQuantity(event.quantity)}
                          </span>{" "}
                          ·{" "}
                          {item
                            ? itemLabel(equipment, item)
                            : event.assignmentItemId}
                        </p>
                        <time
                          dateTime={event.returnedAt}
                          className="font-mono text-xs text-ink-muted"
                        >
                          {formatTimestamp(event.returnedAt)}
                        </time>
                      </div>
                      <p className="mt-0.5 font-mono text-xs break-all text-ink-muted">
                        Recorded by{" "}
                        <span title="User ID">{event.returnedById}</span>
                      </p>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
        </div>

        <aside className="flex min-w-0 flex-col gap-6">
          <section
            aria-labelledby="assignment-context-heading"
            className="rounded-xl bg-card p-4 shadow-card md:p-5"
          >
            <h2
              id="assignment-context-heading"
              className="mb-3 text-title font-semibold text-ink"
            >
              Record
            </h2>
            <dl className="grid gap-2 text-sm">
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-label font-semibold uppercase text-ink-muted">
                  Base
                </dt>
                <dd className="text-right text-ink">{baseLabel}</dd>
              </div>
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-label font-semibold uppercase text-ink-muted">
                  Assigned
                </dt>
                <dd className="text-right font-mono tabular-nums text-ink">
                  {formatBusinessDate(assignment.assignedAt)}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-label font-semibold uppercase text-ink-muted">
                  Status
                </dt>
                <dd className="text-right">
                  <StatusChip kind="assignment" status={assignment.status} />
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-label font-semibold uppercase text-ink-muted">
                  Recorded
                </dt>
                <dd className="text-right font-mono text-xs text-ink-secondary">
                  {formatTimestamp(assignment.createdAt)}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-label font-semibold uppercase text-ink-muted">
                  Updated
                </dt>
                <dd className="text-right font-mono text-xs text-ink-secondary">
                  {formatTimestamp(assignment.updatedAt)}
                </dd>
              </div>
              {assignment.closedAt ? (
                <div className="flex items-baseline justify-between gap-3">
                  <dt className="text-label font-semibold uppercase text-ink-muted">
                    Closed
                  </dt>
                  <dd className="text-right font-mono text-xs text-ink-secondary">
                    {formatTimestamp(assignment.closedAt)}
                  </dd>
                </div>
              ) : null}
              <div className="flex items-baseline justify-between gap-3 border-t border-line pt-2">
                <dt className="text-label font-semibold uppercase text-ink-muted">
                  Outstanding
                </dt>
                <dd className="text-right font-mono text-title tabular-nums text-ink">
                  {formatQuantity(
                    assignment.items.reduce(
                      (sum, item) => sum + item.outstandingQty,
                      0,
                    ),
                  )}
                </dd>
              </div>
            </dl>
            {assignment.notes ? (
              <div className="mt-3 border-t border-line pt-3">
                <h3 className="text-label font-semibold uppercase text-ink-muted">
                  Notes
                </h3>
                <p className="mt-1 text-sm whitespace-pre-wrap text-ink-secondary">
                  {assignment.notes}
                </p>
              </div>
            ) : null}
          </section>

          {canRecordReturn ? (
            <section
              aria-labelledby="return-section-heading"
              className="rounded-xl bg-card p-4 shadow-card md:p-5"
            >
              <h2 id="return-section-heading" className="sr-only">
                Return
              </h2>
              <ReturnForm
                assignmentId={assignment.id}
                items={outstandingItems.map((item) => ({
                  id: item.id,
                  label: itemLabel(equipment, item),
                  outstanding: item.outstandingQty,
                  unit:
                    equipment.get(item.equipmentTypeId)?.unitOfMeasure ??
                    "units",
                }))}
              />
            </section>
          ) : (
            <p className="rounded-xl border border-line bg-surface-sunken/50 px-4 py-3 text-xs text-ink-muted">
              {assignment.status === "RETURNED"
                ? "This assignment is fully settled. Its record is final."
                : !canReturn
                  ? "Returns are recorded by an Admin or Base Commander."
                  : "Nothing remains to return."}
            </p>
          )}
        </aside>
      </div>
    </div>
  );
}
