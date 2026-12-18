import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

type PaginationProps = {
  page: number;
  pageSize: number;
  total: number;
  basePath: string;
  /** Current normalized filters, preserved on every page link. */
  params: Record<string, string | undefined>;
};

function pageCount(total: number, pageSize: number): number {
  return Math.max(1, Math.ceil(total / pageSize));
}

/**
 * Server-rendered page controls: real links, no client state. The range is
 * 1-based and inclusive, matching the API's `page`/`pageSize`.
 */
export function Pagination({
  page,
  pageSize,
  total,
  basePath,
  params,
}: PaginationProps) {
  const pages = pageCount(total, pageSize);
  const current = Math.min(Math.max(page, 1), pages);
  const first = total === 0 ? 0 : (current - 1) * pageSize + 1;
  const last = Math.min(current * pageSize, total);

  function hrefFor(target: number): string {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value && key !== "page") search.set(key, value);
    }
    if (target > 1) search.set("page", String(target));
    const query = search.toString();
    return query ? `${basePath}?${query}` : basePath;
  }

  return (
    <nav
      aria-label="Pagination"
      className="flex flex-wrap items-center justify-between gap-3"
    >
      <p className="font-mono text-xs text-ink-muted tabular-nums">
        {first}–{last} of {total}
      </p>
      <div className="flex items-center gap-2">
        <span className="text-xs text-ink-muted">
          Page {current} of {pages}
        </span>
        {current > 1 ? (
          <Button asChild variant="outline" size="sm">
            <Link href={hrefFor(current - 1)} rel="prev">
              <ChevronLeft aria-hidden="true" />
              Previous
            </Link>
          </Button>
        ) : (
          <Button variant="outline" size="sm" disabled>
            <ChevronLeft aria-hidden="true" />
            Previous
          </Button>
        )}
        {current < pages ? (
          <Button asChild variant="outline" size="sm">
            <Link href={hrefFor(current + 1)} rel="next">
              Next
              <ChevronRight aria-hidden="true" />
            </Link>
          </Button>
        ) : (
          <Button variant="outline" size="sm" disabled>
            Next
            <ChevronRight aria-hidden="true" />
          </Button>
        )}
      </div>
    </nav>
  );
}
