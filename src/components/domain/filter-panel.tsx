"use client";

import { ChevronDown, SlidersHorizontal } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type FilterPanelProps = {
  children: ReactNode;
  /** Shown on the toggle so hidden filters are not invisible. */
  activeCount?: number;
  className?: string;
};

/**
 * Mobile-only collapse for filter sections: the controls are hidden until the
 * Filters button is pressed, and always visible from md upward. The count keeps
 * active filters discoverable while the panel is closed.
 */
export function FilterPanel({
  children,
  activeCount = 0,
  className,
}: FilterPanelProps) {
  const [open, setOpen] = useState(false);
  const panelId = useId();

  return (
    <div className={className}>
      <Button
        type="button"
        variant="outline"
        className="h-11 w-full justify-between md:hidden"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((current) => !current)}
      >
        <span className="flex items-center gap-2">
          <SlidersHorizontal aria-hidden="true" />
          Filters
          {activeCount > 0 ? (
            <span className="inline-flex size-5 items-center justify-center rounded-full bg-field-soft font-mono text-[11px] text-field-deep">
              {activeCount}
            </span>
          ) : null}
        </span>
        <ChevronDown
          aria-hidden="true"
          className={cn(
            "transition-transform motion-reduce:transition-none",
            open && "rotate-180",
          )}
        />
      </Button>
      <div
        id={panelId}
        className={cn(open ? "mt-3 block" : "hidden md:mt-0 md:block")}
      >
        {children}
      </div>
    </div>
  );
}
