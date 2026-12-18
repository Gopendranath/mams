import { MapPin } from "lucide-react";
import { baseContextLabel, roleLabel } from "@/lib/roles";
import { cn } from "@/lib/utils";

type ContextChipProps = {
  role?: string | null;
  className?: string;
};

/**
 * Base and role context. The base side is a placeholder until the Bases
 * module supplies real scope; it never claims a base the user may not have.
 */
export function ContextChip({ role, className }: ContextChipProps) {
  return (
    <div
      className={cn(
        "flex items-center gap-2 rounded-md border border-line bg-surface-sunken px-2.5 py-1.5",
        className,
      )}
    >
      <MapPin className="size-3.5 text-ink-muted" aria-hidden="true" />
      <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-ink-secondary">
        {baseContextLabel(role)}
      </span>
      <span aria-hidden="true" className="h-3 w-px bg-line-strong" />
      <span className="text-[11px] font-medium text-ink">
        {roleLabel(role)}
      </span>
    </div>
  );
}
