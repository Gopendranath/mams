import { StatusChip } from "@/components/domain/status-chip";
import {
  formatBusinessDate,
  formatDateTime,
} from "@/components/transfers/format";
import type { TransferDetailDto } from "@/server/modules/transfers/types";
import { cn } from "@/lib/utils";

type StepTone = "done" | "current" | "upcoming" | "danger" | "muted";

type Step = {
  key: string;
  label: string;
  detail?: string;
  timestamp: string | null;
  actor?: string | null;
  businessDate?: string | null;
  tone: StepTone;
};

const DOT_CLASSES: Record<StepTone, string> = {
  done: "border-field bg-field",
  current: "border-signal bg-signal ring-4 ring-signal-soft",
  upcoming: "border-line-strong bg-surface",
  danger: "border-danger bg-danger",
  muted: "border-line-strong bg-surface-sunken",
};

const LABEL_CLASSES: Record<StepTone, string> = {
  done: "text-ink",
  current: "text-ink",
  upcoming: "text-ink-muted",
  danger: "text-danger",
  muted: "text-ink-secondary",
};

function buildSteps(transfer: TransferDetailDto): Step[] {
  const created: Step = {
    key: "created",
    label: "Draft created",
    timestamp: transfer.createdAt,
    actor: transfer.createdBy.displayName,
    tone: "done",
  };

  switch (transfer.status) {
    case "DRAFT":
      return [
        { ...created, tone: "current" },
        {
          key: "dispatch",
          label: "Dispatched",
          detail: "Stock leaves the source base and becomes in transit.",
          timestamp: null,
          tone: "upcoming",
        },
        {
          key: "receive",
          label: "Received",
          detail: "The destination confirms receipt and stock enters it.",
          timestamp: null,
          tone: "upcoming",
        },
      ];
    case "DISPATCHED":
      return [
        created,
        {
          key: "dispatch",
          label: "Dispatched",
          timestamp: transfer.dispatchedAt,
          actor: transfer.dispatchedBy?.displayName,
          businessDate: transfer.dispatchDate,
          tone: "current",
        },
        {
          key: "receive",
          label: "Received",
          detail: "Waiting for the destination base to confirm receipt.",
          timestamp: null,
          tone: "upcoming",
        },
      ];
    case "RECEIVED":
      return [
        created,
        {
          key: "dispatch",
          label: "Dispatched",
          timestamp: transfer.dispatchedAt,
          actor: transfer.dispatchedBy?.displayName,
          businessDate: transfer.dispatchDate,
          tone: "done",
        },
        {
          key: "receive",
          label: "Received",
          timestamp: transfer.receivedAt,
          actor: transfer.receivedBy?.displayName,
          businessDate: transfer.receiveDate,
          tone: "done",
        },
      ];
    case "CANCELLED":
      return [
        created,
        {
          key: "cancelled",
          label: "Cancelled",
          detail: "The draft was cancelled; no stock moved.",
          timestamp: transfer.cancelledAt,
          actor: transfer.cancelledBy?.displayName,
          tone: "muted",
        },
      ];
    case "REVERSED":
      return [
        created,
        {
          key: "dispatch",
          label: "Dispatched",
          timestamp: transfer.dispatchedAt,
          actor: transfer.dispatchedBy?.displayName,
          businessDate: transfer.dispatchDate,
          tone: "done",
        },
        {
          key: "reversed",
          label: "Reversed",
          detail:
            "An Admin reversed the dispatch; stock returned to the source.",
          timestamp: transfer.reversedAt,
          actor: transfer.reversedBy?.displayName,
          tone: "danger",
        },
      ];
  }
}

/** Draft -> Dispatched -> Received, with the Cancelled and Reversed branches. */
export function TransferLifecycle({
  transfer,
}: {
  transfer: TransferDetailDto;
}) {
  const steps = buildSteps(transfer);

  return (
    <section
      aria-labelledby="transfer-lifecycle-heading"
      className="rounded-xl bg-card p-5 shadow-card"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2
          id="transfer-lifecycle-heading"
          className="text-title font-semibold text-ink"
        >
          Lifecycle
        </h2>
        <StatusChip kind="transfer" status={transfer.status} />
      </div>

      <ol className="mt-4">
        {steps.map((step, index) => (
          <li
            key={step.key}
            className="relative flex gap-3 pb-5 last:pb-0"
            aria-current={step.tone === "current" ? "step" : undefined}
          >
            {index < steps.length - 1 ? (
              <span
                aria-hidden="true"
                className="absolute top-4 left-[7px] h-full w-px bg-line"
              />
            ) : null}
            <span
              aria-hidden="true"
              className={cn(
                "relative z-10 mt-1 size-4 shrink-0 rounded-full border-2",
                DOT_CLASSES[step.tone],
              )}
            />
            <div className="min-w-0">
              <p
                className={cn("text-sm font-medium", LABEL_CLASSES[step.tone])}
              >
                {step.label}
              </p>
              <p className="mt-0.5 font-mono text-xs tabular-nums text-ink-muted">
                {step.timestamp ? formatDateTime(step.timestamp) : "Pending"}
                {step.businessDate
                  ? ` · ${formatBusinessDate(step.businessDate)}`
                  : ""}
              </p>
              {step.actor ? (
                <p className="mt-0.5 text-xs text-ink-muted">by {step.actor}</p>
              ) : null}
              {step.detail ? (
                <p className="mt-1 text-xs text-ink-muted">{step.detail}</p>
              ) : null}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
