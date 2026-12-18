import Link from "next/link";
import { withQuery } from "@/lib/search-params";
import { cn } from "@/lib/utils";
import { MovementKindChip } from "./movement-kind-chip";
import { MOVEMENT_KIND_LABELS, type MovementKind } from "./movement-kind";

const KINDS: MovementKind[] = [
  "PURCHASE",
  "TRANSFER_IN",
  "TRANSFER_OUT",
  "EXPENDITURE",
  "ADJUSTMENT",
];

type LedgerKindFilterProps = {
  /** Effective filters, without `kind` and without `page`. */
  params: Record<string, string>;
  activeKind?: MovementKind;
};

/**
 * Kind chips double as the ledger filter. Links are server-rendered, so the
 * filter works without client JavaScript and the URL stays shareable.
 */
export function LedgerKindFilter({
  params,
  activeKind,
}: LedgerKindFilterProps) {
  const withoutKind = { ...params };
  delete withoutKind.kind;
  return (
    <nav aria-label="Filter by movement kind" className="flex flex-wrap gap-2">
      <Link
        href={withQuery("/inventory/ledger", withoutKind)}
        aria-current={activeKind ? undefined : "true"}
        className={cn(
          "inline-flex min-h-11 items-center rounded-full px-2.5 py-[3px] text-label font-semibold uppercase text-ink-secondary transition-colors hover:bg-surface-sunken focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 sm:min-h-8",
          !activeKind && "bg-surface-sunken ring-1 ring-line-strong",
        )}
      >
        All kinds
      </Link>
      {KINDS.map((kind) => {
        const active = activeKind === kind;
        return (
          <Link
            key={kind}
            href={withQuery("/inventory/ledger", { ...params, kind })}
            aria-current={active ? "true" : undefined}
            aria-label={`Filter to ${MOVEMENT_KIND_LABELS[kind].toLowerCase()} movements`}
            className={cn(
              "inline-flex min-h-11 items-center rounded-full transition-shadow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 sm:min-h-8",
              active &&
                "ring-2 ring-field ring-offset-1 ring-offset-background",
            )}
          >
            <MovementKindChip kind={kind} />
          </Link>
        );
      })}
    </nav>
  );
}
