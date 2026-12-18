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
import { formatQuantity } from "@/components/transfers/format";
import type { TransferItemDto } from "@/server/modules/transfers/types";

/**
 * Lines of the transfer document. Asset references are shown per line; the
 * quantity is the document quantity, not a live balance.
 */
export function TransferItems({ items }: { items: TransferItemDto[] }) {
  const total = items.reduce((sum, item) => sum + item.quantity, 0);

  return (
    <Table containerLabel="Transfer items">
      <TableCaption className="sr-only">
        Equipment lines in this transfer
      </TableCaption>
      <TableHeader className="bg-surface-sunken">
        <TableRow className="border-line hover:bg-transparent">
          <TableHead className="h-10 px-4 text-label font-semibold uppercase text-ink-secondary">
            Equipment
          </TableHead>
          <TableHead className="h-10 px-4 text-label font-semibold uppercase text-ink-secondary">
            Tracking
          </TableHead>
          <TableHead className="h-10 px-4 text-right text-label font-semibold uppercase text-ink-secondary">
            Quantity
          </TableHead>
          <TableHead className="h-10 px-4 text-label font-semibold uppercase text-ink-secondary">
            Asset references
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.map((item) => (
          <TableRow key={item.id} className="border-line">
            <TableCell className="px-4 py-3 align-top text-sm font-medium text-ink">
              {item.equipmentTypeName}
            </TableCell>
            <TableCell className="px-4 py-3 align-top">
              <span className="rounded-sm border border-line bg-surface-sunken px-1.5 py-0.5 text-label font-semibold uppercase text-ink-secondary">
                {item.trackingMode}
              </span>
            </TableCell>
            <TableCell className="px-4 py-3 text-right align-top font-mono text-mono tabular-nums">
              {formatQuantity(item.quantity)}
            </TableCell>
            <TableCell className="max-w-72 px-4 py-3 align-top whitespace-normal">
              {item.assetIds === null ? (
                <span className="text-xs text-ink-muted">Quantity-tracked</span>
              ) : (
                <details className="group">
                  <summary className="cursor-pointer text-xs text-field underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                    {formatQuantity(item.assetIds.length)} serialized asset
                    {item.assetIds.length === 1 ? "" : "s"}
                  </summary>
                  <ul className="mt-2 grid gap-1">
                    {item.assetIds.map((assetId) => (
                      <li
                        key={assetId}
                        className="break-all font-mono text-xs text-ink-secondary"
                      >
                        {assetId}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
      <TableFooter className="border-line bg-surface-sunken/60">
        <TableRow className="hover:bg-transparent">
          <TableCell className="px-4 py-2 text-label font-semibold uppercase text-ink-secondary">
            Total
          </TableCell>
          <TableCell className="px-4 py-2" />
          <TableCell className="px-4 py-2 text-right font-mono text-mono font-medium tabular-nums">
            {formatQuantity(total)}
          </TableCell>
          <TableCell className="px-4 py-2" />
        </TableRow>
      </TableFooter>
    </Table>
  );
}
