import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type KpiDelta = {
  direction: "up" | "down" | "flat";
  label: string;
};

type KpiTileProps = {
  label: string;
  value: string;
  unit?: string;
  context?: string;
  delta?: KpiDelta;
  href?: string;
  emphasis?: boolean;
  icon?: ReactNode;
  className?: string;
};

function Delta({ delta }: { delta: KpiDelta }) {
  const Icon =
    delta.direction === "up"
      ? ArrowUpRight
      : delta.direction === "down"
        ? ArrowDownRight
        : Minus;
  return (
    <span className="inline-flex items-center gap-1 text-xs font-medium text-ink-secondary">
      <Icon className="size-3.5" aria-hidden="true" />
      {delta.label}
    </span>
  );
}

/**
 * A lifted surface you can act in. The figure is Display serif with tabular
 * numerals (the Human Number Rule); the label stays in Label style.
 */
export function KpiTile({
  label,
  value,
  unit,
  context,
  delta,
  href,
  emphasis = false,
  icon,
  className,
}: KpiTileProps) {
  const body = (
    <>
      <div className="flex items-start justify-between gap-3">
        <p className="text-label font-semibold uppercase text-ink-muted">
          {label}
        </p>
        {icon ? (
          <span className="text-field" aria-hidden="true">
            {icon}
          </span>
        ) : null}
      </div>
      <div className="space-y-1.5">
        <p
          className={cn(
            "flex items-baseline gap-1.5 font-heading leading-none text-ink tabular-nums",
            emphasis ? "text-4xl" : "text-3xl",
          )}
        >
          {value}
          {unit ? (
            <span className="font-sans text-xs font-medium text-ink-muted">
              {unit}
            </span>
          ) : null}
        </p>
        {context || delta ? (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {context ? (
              <p className="text-xs text-ink-muted">{context}</p>
            ) : null}
            {delta ? <Delta delta={delta} /> : null}
          </div>
        ) : null}
      </div>
    </>
  );

  const classes = cn(
    "flex h-full flex-col justify-between gap-6 rounded-xl bg-card p-5 text-left shadow-card md:p-6",
    className,
  );

  if (href) {
    return (
      <Link
        href={href}
        className={cn(
          classes,
          "transition-shadow hover:shadow-overlay-low focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
        )}
      >
        {body}
      </Link>
    );
  }

  return <div className={classes}>{body}</div>;
}
