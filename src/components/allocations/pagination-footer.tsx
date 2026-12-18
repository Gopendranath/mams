import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { formatQuantity } from "./format";
import { hrefWithParams } from "./filters";

type PaginationFooterProps = {
  path: string;
  params: Record<string, string | undefined>;
  page: number;
  pageSize: number;
  total: number;
  itemLabel: string;
};

/**
 * Server-side pagination: the URL carries the page, the server does the
 * slicing, and the count is always stated in words as well as figures.
 */
export function PaginationFooter({
  path,
  params,
  page,
  pageSize,
  total,
  itemLabel,
}: PaginationFooterProps) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(page, 1), totalPages);
  const start = total === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const end = Math.min(safePage * pageSize, total);

  return (
    <nav
      aria-label="Pagination"
      className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
    >
      <p className="text-xs text-ink-muted">
        Showing{" "}
        <span className="font-mono tabular-nums text-ink-secondary">
          {formatQuantity(start)}–{formatQuantity(end)}
        </span>{" "}
        of{" "}
        <span className="font-mono tabular-nums text-ink-secondary">
          {formatQuantity(total)}
        </span>{" "}
        {itemLabel} · page{" "}
        <span className="font-mono tabular-nums text-ink-secondary">
          {safePage}
        </span>{" "}
        of{" "}
        <span className="font-mono tabular-nums text-ink-secondary">
          {totalPages}
        </span>
      </p>
      <div className="flex items-center gap-2">
        {safePage > 1 ? (
          <Button
            asChild
            variant="outline"
            size="sm"
            className="min-h-11 md:min-h-7"
          >
            <Link
              href={hrefWithParams(path, { ...params, page: safePage - 1 })}
              rel="prev"
            >
              <ChevronLeft aria-hidden="true" />
              Previous
            </Link>
          </Button>
        ) : (
          <Button
            variant="outline"
            size="sm"
            disabled
            className="min-h-11 md:min-h-7"
          >
            <ChevronLeft aria-hidden="true" />
            Previous
          </Button>
        )}
        {safePage < totalPages ? (
          <Button
            asChild
            variant="outline"
            size="sm"
            className="min-h-11 md:min-h-7"
          >
            <Link
              href={hrefWithParams(path, { ...params, page: safePage + 1 })}
              rel="next"
            >
              Next
              <ChevronRight aria-hidden="true" />
            </Link>
          </Button>
        ) : (
          <Button
            variant="outline"
            size="sm"
            disabled
            className="min-h-11 md:min-h-7"
          >
            Next
            <ChevronRight aria-hidden="true" />
          </Button>
        )}
      </div>
    </nav>
  );
}
