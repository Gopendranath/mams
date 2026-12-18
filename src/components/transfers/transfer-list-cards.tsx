import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { StatusChip } from "@/components/domain/status-chip";
import {
  formatBusinessDate,
  formatQuantity,
  shortId,
} from "@/components/transfers/format";
import type { TransferSummaryDto } from "@/server/modules/transfers/types";

/**
 * The list as stacked record cards below 768px (DESIGN.md "Responsive
 * behaviour"): identifier, status, route, quantity and in-transit stay.
 */
export function TransferListCards({
  transfers,
}: {
  transfers: TransferSummaryDto[];
}) {
  return (
    <ul className="grid gap-3 md:hidden">
      {transfers.map((transfer) => (
        <li key={transfer.id}>
          <Link
            href={`/transfers/${transfer.id}`}
            className="block rounded-xl bg-card p-4 shadow-card transition-shadow hover:shadow-overlay-low focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <div className="flex items-center justify-between gap-3">
              <span className="font-mono text-mono text-ink-secondary">
                {shortId(transfer.id)}
              </span>
              <StatusChip kind="transfer" status={transfer.status} />
            </div>
            <p className="mt-2 flex flex-wrap items-center gap-1.5 text-sm font-medium text-ink">
              <span className="font-mono">{transfer.sourceBase.code}</span>
              <ArrowRight
                className="size-3.5 text-ink-muted"
                aria-hidden="true"
              />
              <span className="font-mono">{transfer.destinationBase.code}</span>
              <span className="text-xs font-normal text-ink-muted">
                {transfer.sourceBase.name} to {transfer.destinationBase.name}
              </span>
            </p>
            <dl className="mt-3 grid grid-cols-3 gap-2 text-xs text-ink-muted">
              <div>
                <dt>Quantity</dt>
                <dd className="font-mono text-mono text-ink">
                  {formatQuantity(transfer.totalQuantity)}
                </dd>
              </div>
              <div>
                <dt>In transit</dt>
                <dd className="font-mono text-mono text-ink">
                  {formatQuantity(transfer.inTransitQuantity)}
                </dd>
              </div>
              <div>
                <dt>Dispatched</dt>
                <dd className="font-mono text-mono text-ink">
                  {transfer.dispatchDate
                    ? formatBusinessDate(transfer.dispatchDate)
                    : "Not yet"}
                </dd>
              </div>
            </dl>
          </Link>
        </li>
      ))}
    </ul>
  );
}
