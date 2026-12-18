import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { formatQuantity } from "@/lib/format";
import { withQuery } from "@/lib/search-params";

type PaginationFooterProps = {
  basePath: string;
  /** Effective filters, without `page`. */
  params: Record<string, string>;
  page: number;
  pageSize: number;
  total: number;
  itemLabel: string;
};

/**
 * Server-side pagination controls. Every link preserves the active filters;
 * an out-of-range page is clamped for display and navigation.
 */
export function PaginationFooter({
  basePath,
  params,
  page,
  pageSize,
  total,
  itemLabel,
}: PaginationFooterProps) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(page, 1), totalPages);
  const first = total === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const last = Math.min(safePage * pageSize, total);
  const hasPrevious = safePage > 1;
  const hasNext = safePage < totalPages;

  return (
    <nav
      aria-label={`${itemLabel} pagination`}
      className="flex flex-wrap items-center justify-between gap-3"
    >
      <p className="text-xs text-ink-muted">
        Showing{" "}
        <span className="font-mono tabular-nums">
          {formatQuantity(first)}–{formatQuantity(last)}
        </span>{" "}
        of{" "}
        <span className="font-mono tabular-nums">{formatQuantity(total)}</span>{" "}
        {itemLabel}
      </p>
      <div className="flex items-center gap-2">
        {hasPrevious ? (
          <Button asChild variant="outline" size="sm" className="h-11 sm:h-8">
            <Link
              href={withQuery(basePath, {
                ...params,
                page: safePage - 1,
              })}
              aria-label="Previous page"
            >
              <ChevronLeft aria-hidden="true" />
              Previous
            </Link>
          </Button>
        ) : (
          <Button variant="outline" size="sm" className="h-11 sm:h-8" disabled>
            <ChevronLeft aria-hidden="true" />
            Previous
          </Button>
        )}
        <p className="min-w-24 text-center text-xs text-ink-secondary">
          Page <span className="font-mono tabular-nums">{safePage}</span> of{" "}
          <span className="font-mono tabular-nums">{totalPages}</span>
        </p>
        {hasNext ? (
          <Button asChild variant="outline" size="sm" className="h-11 sm:h-8">
            <Link
              href={withQuery(basePath, {
                ...params,
                page: safePage + 1,
              })}
              aria-label="Next page"
            >
              Next
              <ChevronRight aria-hidden="true" />
            </Link>
          </Button>
        ) : (
          <Button variant="outline" size="sm" className="h-11 sm:h-8" disabled>
            Next
            <ChevronRight aria-hidden="true" />
          </Button>
        )}
      </div>
    </nav>
  );
}
