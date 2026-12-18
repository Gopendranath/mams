"use client";

import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  ApiError,
  apiRequest,
  describeApiError,
  newIdempotencyKey,
} from "@/components/transfers/api-client";
import {
  formatQuantity,
  todayBusinessDate,
} from "@/components/transfers/format";
import type { TransferDetailDto } from "@/server/modules/transfers/types";
import { cn } from "@/lib/utils";

export type TransferAction = "DISPATCH" | "RECEIVE" | "CANCEL" | "REVERSE";

type ActionMeta = {
  title: string;
  consequence: string;
  confirm: string;
  pending: string;
  success: string;
  tone: "signal" | "danger";
  requiresKey: boolean;
};

const ACTION_META: Record<TransferAction, ActionMeta> = {
  DISPATCH: {
    title: "Dispatch transfer",
    consequence:
      "Stock leaves the source base now and is in transit until the destination receives it.",
    confirm: "Dispatch transfer",
    pending: "Dispatching…",
    success: "Transfer dispatched. Stock left the source base.",
    tone: "signal",
    requiresKey: true,
  },
  RECEIVE: {
    title: "Receive transfer",
    consequence:
      "Stock enters the destination base now and the shipment stops being in transit.",
    confirm: "Receive transfer",
    pending: "Receiving…",
    success: "Transfer received at the destination base.",
    tone: "signal",
    requiresKey: true,
  },
  CANCEL: {
    title: "Cancel draft",
    consequence:
      "The draft is closed permanently. No stock has moved, and a cancelled transfer cannot be reopened.",
    confirm: "Cancel draft",
    pending: "Cancelling…",
    success: "Draft cancelled.",
    tone: "danger",
    requiresKey: false,
  },
  REVERSE: {
    title: "Reverse dispatch",
    consequence:
      "The dispatched stock is returned to the source base and the transfer is closed as reversed. The destination will no longer be able to receive it.",
    confirm: "Reverse transfer",
    pending: "Reversing…",
    success: "Transfer reversed. Stock returned to the source base.",
    tone: "danger",
    requiresKey: true,
  },
};

function endpointFor(action: TransferAction, id: string): string {
  switch (action) {
    case "DISPATCH":
      return `/api/v1/transfers/${id}/dispatch`;
    case "RECEIVE":
      return `/api/v1/transfers/${id}/receive`;
    case "CANCEL":
      return `/api/v1/transfers/${id}/cancel`;
    case "REVERSE":
      return `/api/v1/transfers/${id}/reverse`;
  }
}

function payloadFor(
  action: TransferAction,
  businessDate: string,
  reason: string,
): Record<string, string> {
  switch (action) {
    case "DISPATCH":
      return businessDate ? { dispatchDate: businessDate } : {};
    case "RECEIVE":
      return businessDate ? { receiveDate: businessDate } : {};
    case "CANCEL":
      return reason.trim() ? { reason: reason.trim() } : {};
    case "REVERSE":
      return { reason: reason.trim() };
  }
}

type TransferActionDialogProps = {
  action: TransferAction;
  transfer: TransferDetailDto;
  onClose: () => void;
};

/**
 * Confirmation for every lifecycle command. Restates the base, equipment and
 * quantities, keeps the dialog open while the server decides, and never
 * shows a new status before the response arrives.
 */
export function TransferActionDialog({
  action,
  transfer,
  onClose,
}: TransferActionDialogProps) {
  const router = useRouter();
  const meta = ACTION_META[action];
  const [businessDate, setBusinessDate] = useState("");
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<{
    message: string;
    code?: string;
  } | null>(null);
  const [reasonError, setReasonError] = useState<string | null>(null);

  // A key is generated per logical payload: a retry of the same request
  // replays the stored response instead of applying twice.
  const keyRef = useRef<{ key: string; fingerprint: string } | null>(null);

  const today = todayBusinessDate();
  const base =
    action === "RECEIVE" ? transfer.destinationBase : transfer.sourceBase;
  const baseLabel = action === "RECEIVE" ? "Destination base" : "Source base";

  function handleOpenChange(next: boolean) {
    if (pending) return;
    if (!next) onClose();
  }

  async function handleConfirm() {
    setError(null);

    if (action === "REVERSE") {
      const trimmed = reason.trim();
      if (trimmed.length < 3 || trimmed.length > 500) {
        setReasonError("Enter a reason between 3 and 500 characters.");
        document.getElementById("transfer-action-reason")?.focus();
        return;
      }
    }
    setReasonError(null);

    const payload = payloadFor(action, businessDate, reason);
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };

    if (meta.requiresKey) {
      const fingerprint = JSON.stringify({ action, id: transfer.id, payload });
      if (keyRef.current?.fingerprint !== fingerprint) {
        keyRef.current = { key: newIdempotencyKey(), fingerprint };
      }
      headers["Idempotency-Key"] = keyRef.current.key;
    }

    setPending(true);
    try {
      await apiRequest<TransferDetailDto>(endpointFor(action, transfer.id), {
        method: "POST",
        headers,
        body: JSON.stringify(payload),
      });
      toast.success(meta.success);
      onClose();
      // Authoritative status and stock come only from this fresh server read.
      router.refresh();
    } catch (caught) {
      const requestId =
        caught instanceof ApiError && caught.requestId
          ? ` Request ID: ${caught.requestId}`
          : "";
      setError({
        message: `${describeApiError(caught)}${requestId}`,
        code: caught instanceof ApiError ? caught.code : undefined,
      });
    } finally {
      setPending(false);
    }
  }

  const dateMin =
    action === "DISPATCH"
      ? transfer.createdAt.slice(0, 10)
      : action === "RECEIVE"
        ? (transfer.dispatchDate ?? undefined)
        : undefined;

  return (
    <Dialog open onOpenChange={handleOpenChange}>
      <DialogContent showCloseButton={!pending} className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-headline font-normal">
            {meta.title}
          </DialogTitle>
          <DialogDescription>{meta.consequence}</DialogDescription>
        </DialogHeader>

        <dl className="grid gap-2 rounded-md border border-line bg-surface-sunken/60 p-3 text-sm">
          <div className="flex items-baseline justify-between gap-4">
            <dt className="text-label font-semibold uppercase text-ink-muted">
              {baseLabel}
            </dt>
            <dd className="text-right text-ink">
              <span className="font-mono text-mono">{base.code}</span>{" "}
              <span>{base.name}</span>
            </dd>
          </div>
          {transfer.items.map((item) => (
            <div
              key={item.id}
              className="flex items-baseline justify-between gap-4"
            >
              <dt className="text-label font-semibold uppercase text-ink-muted">
                {item.equipmentTypeName}
              </dt>
              <dd className="text-right font-mono text-mono tabular-nums text-ink">
                × {formatQuantity(item.quantity)}
              </dd>
            </div>
          ))}
          <div className="flex items-baseline justify-between gap-4 border-t border-line pt-2">
            <dt className="text-label font-semibold uppercase text-ink-muted">
              Total quantity
            </dt>
            <dd className="text-right font-mono text-mono font-medium tabular-nums text-ink">
              {formatQuantity(transfer.totalQuantity)}
            </dd>
          </div>
        </dl>

        {action === "DISPATCH" || action === "RECEIVE" ? (
          <div className="grid gap-1.5">
            <Label htmlFor="transfer-action-date">
              Business date{" "}
              <span className="font-normal text-ink-muted">(optional)</span>
            </Label>
            <Input
              id="transfer-action-date"
              type="date"
              value={businessDate}
              min={dateMin}
              max={today}
              onChange={(event) => setBusinessDate(event.target.value)}
              disabled={pending}
              className="h-11 md:h-8"
            />
            <p className="text-xs text-ink-muted">
              Defaults to today (UTC). Backdating is limited to the transfer
              dates recorded above.
            </p>
          </div>
        ) : null}

        {action === "CANCEL" || action === "REVERSE" ? (
          <div className="grid gap-1.5">
            <Label htmlFor="transfer-action-reason">
              Reason{" "}
              <span className="font-normal text-ink-muted">
                {action === "REVERSE" ? "(required)" : "(optional)"}
              </span>
            </Label>
            <textarea
              id="transfer-action-reason"
              rows={3}
              maxLength={500}
              value={reason}
              onChange={(event) => {
                setReason(event.target.value);
                if (reasonError) setReasonError(null);
              }}
              disabled={pending}
              aria-invalid={reasonError ? true : undefined}
              aria-describedby={
                reasonError ? "transfer-action-reason-error" : undefined
              }
              className="w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-base transition-colors outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 md:text-sm"
              placeholder={
                action === "REVERSE"
                  ? "Why is this shipment being reversed?"
                  : "Why is this draft being cancelled?"
              }
            />
            {reasonError ? (
              <p
                id="transfer-action-reason-error"
                className="text-xs text-danger"
              >
                {reasonError}
              </p>
            ) : (
              <p className="text-xs text-ink-muted">
                {action === "REVERSE"
                  ? "The reason is stored in the audit trail (3-500 characters)."
                  : "The reason is stored in the audit trail when supplied."}
              </p>
            )}
          </div>
        ) : null}

        {error ? (
          <Alert variant="destructive">
            <AlertTitle>
              {error.code ? `${error.code}` : "Action failed"}
            </AlertTitle>
            <AlertDescription>{error.message}</AlertDescription>
          </Alert>
        ) : null}

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => handleOpenChange(false)}
            disabled={pending}
            className="h-11 md:h-8"
          >
            Cancel
          </Button>
          <Button
            type="button"
            onClick={handleConfirm}
            disabled={pending}
            className={cn(
              "h-11 text-white md:h-8",
              meta.tone === "danger"
                ? "bg-danger hover:bg-danger/90 focus-visible:ring-danger/40"
                : "bg-signal hover:bg-signal/90 focus-visible:ring-signal/40",
            )}
          >
            {pending ? (
              <>
                <Loader2
                  className="animate-spin motion-reduce:animate-none"
                  aria-hidden="true"
                />
                {meta.pending}
              </>
            ) : (
              meta.confirm
            )}
          </Button>
        </DialogFooter>
        <span role="status" className="sr-only">
          {pending ? meta.pending : ""}
        </span>
      </DialogContent>
    </Dialog>
  );
}
