import { cn } from "@/lib/utils";

type StateBadgeProps = {
  active: boolean;
  activeLabel?: string;
  inactiveLabel?: string;
  className?: string;
};

/** Text first, colour second (DESIGN: The State-Is-Not-Colour Rule). */
export function StateBadge({
  active,
  activeLabel = "Active",
  inactiveLabel = "Inactive",
  className,
}: StateBadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-[3px] text-label font-semibold uppercase",
        active ? "bg-ok-soft text-ok" : "bg-surface-sunken text-ink-muted",
        className,
      )}
    >
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      {active ? activeLabel : inactiveLabel}
    </span>
  );
}
