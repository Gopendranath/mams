import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

type DataTableShellProps = {
  toolbar?: ReactNode;
  footer?: ReactNode;
  /**
   * Rendered under the table (typically its header row) instead of the
   * footer. Presence means the data set is empty.
   */
  emptyState?: ReactNode;
  children: ReactNode;
  className?: string;
};

/**
 * The frame every list page shares: lifted surface, optional toolbar, the
 * table, then either the empty state or the pagination footer.
 */
export function DataTableShell({
  toolbar,
  footer,
  emptyState,
  children,
  className,
}: DataTableShellProps) {
  return (
    <div
      className={cn(
        "overflow-hidden rounded-xl bg-card shadow-card",
        className,
      )}
    >
      {toolbar ? (
        <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3">
          {toolbar}
        </div>
      ) : null}
      <div className="overflow-x-auto">{children}</div>
      {emptyState ? (
        <div className="border-t border-line px-4 py-6">{emptyState}</div>
      ) : footer ? (
        <div className="border-t border-line px-4 py-3">{footer}</div>
      ) : null}
    </div>
  );
}
