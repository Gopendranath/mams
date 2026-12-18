"use client";

import { useRef, useState, type ReactElement } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

export type ConfirmDetail = {
  label: string;
  value: string;
  mono?: boolean;
};

type ConfirmDialogProps = {
  trigger: ReactElement;
  title: string;
  /** One sentence stating the consequence, not a generic "Are you sure?". */
  consequence: string;
  /** Restate the affected base, equipment and quantity here. */
  details: ConfirmDetail[];
  confirmLabel: string;
  onConfirm?: () => void | Promise<void>;
  className?: string;
};

/**
 * The irreversible-action pattern: consequence first, affected records
 * restated, destructive action last. Closes only after the action settles.
 */
export function ConfirmDialog({
  trigger,
  title,
  consequence,
  details,
  confirmLabel,
  onConfirm,
  className,
}: ConfirmDialogProps) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const requestIdRef = useRef(0);

  async function handleConfirm() {
    const requestId = ++requestIdRef.current;
    setPending(true);
    try {
      await onConfirm?.();
      if (requestIdRef.current === requestId) setOpen(false);
    } finally {
      if (requestIdRef.current === requestId) setPending(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!pending) setOpen(next);
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent
        showCloseButton={!pending}
        className={cn("sm:max-w-md", className)}
      >
        <DialogHeader>
          <DialogTitle className="text-headline font-normal">
            {title}
          </DialogTitle>
          <DialogDescription>{consequence}</DialogDescription>
        </DialogHeader>
        <dl className="grid gap-2 rounded-md border border-line bg-surface-sunken/60 p-3 text-sm">
          {details.map((detail) => (
            <div
              key={detail.label}
              className="flex items-baseline justify-between gap-4"
            >
              <dt className="text-label font-semibold uppercase text-ink-muted">
                {detail.label}
              </dt>
              <dd
                className={cn(
                  "text-right text-ink",
                  detail.mono !== false && "font-mono text-mono tabular-nums",
                )}
              >
                {detail.value}
              </dd>
            </div>
          ))}
        </dl>
        <DialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="outline" disabled={pending}>
              Cancel
            </Button>
          </DialogClose>
          <Button
            type="button"
            onClick={handleConfirm}
            disabled={pending}
            className="bg-danger text-white hover:bg-danger/90 focus-visible:ring-danger/40"
          >
            {pending ? "Working…" : confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
