import Link from "next/link";
import type { PageMeta } from "@/lib/pagination";
import { Button } from "@/components/ui/button";
import { formatQuantity } from "@/components/transfers/format";
import {
  type TransferListQuery,
  transferListHref,
} from "@/app/(app)/transfers/_lib/search-params";

type TransferPaginationProps = {
  query: TransferListQuery;
  meta: PageMeta;
};

/** Count and page controls below the ledger (DESIGN.md "Tables"). */
export function TransferPagination({ query, meta }: TransferPaginationProps) {
  if (meta.total === 0) return null;

  const totalPages = Math.max(1, Math.ceil(meta.total / meta.pageSize));
  const first = (meta.page - 1) * meta.pageSize + 1;
  const last = Math.min(meta.page * meta.pageSize, meta.total);

  return (
    <nav
      aria-label="Transfer pages"
      className="flex flex-wrap items-center justify-between gap-3"
    >
      <p className="text-xs text-ink-muted">
        Showing{" "}
        <span className="font-mono tabular-nums text-ink-secondary">
          {formatQuantity(first)}–{formatQuantity(last)}
        </span>{" "}
        of{" "}
        <span className="font-mono tabular-nums text-ink-secondary">
          {formatQuantity(meta.total)}
        </span>
      </p>
      <div className="flex items-center gap-2">
        {meta.page > 1 ? (
          <Button asChild variant="outline" size="sm">
            <Link href={transferListHref({ ...query, page: meta.page - 1 })}>
              Previous
            </Link>
          </Button>
        ) : (
          <Button variant="outline" size="sm" disabled>
            Previous
          </Button>
        )}
        <span className="min-w-24 text-center text-xs text-ink-muted">
          Page{" "}
          <span className="font-mono tabular-nums text-ink-secondary">
            {meta.page}
          </span>{" "}
          of{" "}
          <span className="font-mono tabular-nums text-ink-secondary">
            {totalPages}
          </span>
        </span>
        {meta.page < totalPages ? (
          <Button asChild variant="outline" size="sm">
            <Link href={transferListHref({ ...query, page: meta.page + 1 })}>
              Next
            </Link>
          </Button>
        ) : (
          <Button variant="outline" size="sm" disabled>
            Next
          </Button>
        )}
      </div>
    </nav>
  );
}
