import Link from "next/link";
import { Button } from "@/components/ui/button";
import {
  purchasesHref,
  type PurchasesQueryParams,
} from "./purchase-pagination-href";

type PurchasePaginationProps = {
  page: number;
  pageSize: number;
  total: number;
  query: PurchasesQueryParams;
};

/**
 * Server-side pagination footer: range, current page and previous/next links.
 * Links keep every active filter; disabled states are rendered as text so no
 * dead link enters the tab order.
 */
export function PurchasePagination({
  page,
  pageSize,
  total,
  query,
}: PurchasePaginationProps) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const first = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const last = Math.min(page * pageSize, total);

  return (
    <nav
      aria-label="Purchases pagination"
      className="flex flex-wrap items-center justify-between gap-3"
    >
      <p className="text-xs text-ink-muted">
        Showing{" "}
        <span className="font-mono tabular-nums">
          {first}–{last}
        </span>{" "}
        of{" "}
        <span className="font-mono tabular-nums">
          {total.toLocaleString("en-GB")}
        </span>
      </p>
      <div className="flex items-center gap-2">
        {page > 1 ? (
          <Button asChild variant="outline" size="sm" className="h-11 md:h-8">
            <Link href={purchasesHref(query, page - 1)} rel="prev">
              Previous
            </Link>
          </Button>
        ) : (
          <Button variant="outline" size="sm" disabled className="h-11 md:h-8">
            Previous
          </Button>
        )}
        <span className="text-xs text-ink-muted">
          Page <span className="font-mono tabular-nums">{page}</span> of{" "}
          <span className="font-mono tabular-nums">{totalPages}</span>
        </span>
        {page < totalPages ? (
          <Button asChild variant="outline" size="sm" className="h-11 md:h-8">
            <Link href={purchasesHref(query, page + 1)} rel="next">
              Next
            </Link>
          </Button>
        ) : (
          <Button variant="outline" size="sm" disabled className="h-11 md:h-8">
            Next
          </Button>
        )}
      </div>
    </nav>
  );
}
