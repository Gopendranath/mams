import { cn } from "@/lib/utils";

/** Posted purchases are terminal, so `RECORDED` is the only status. */
export type PurchaseStatus = "RECORDED";

const TONE_CLASSES: Record<PurchaseStatus, string> = {
  RECORDED: "bg-ok-soft text-ok",
};

/**
 * Status is always text first: the dot and colour are the second channel,
 * never the only one.
 */
export function PurchaseStatusChip({
  status,
  className,
}: {
  status: PurchaseStatus;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-[3px] text-label font-semibold uppercase",
        TONE_CLASSES[status],
        className,
      )}
    >
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      {status}
    </span>
  );
}
