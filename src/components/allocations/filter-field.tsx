import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

type FilterFieldProps = {
  id: string;
  label: string;
  className?: string;
  children: ReactNode;
};

/** Label above one filter control, sized to sit in a wrapping toolbar row. */
export function FilterField({
  id,
  label,
  className,
  children,
}: FilterFieldProps) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      <label
        htmlFor={id}
        className="text-label font-semibold uppercase tracking-[0.06em] text-ink-secondary"
      >
        {label}
      </label>
      {children}
    </div>
  );
}
