"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { formatDateTime, humanizeEnum } from "@/components/admin/format";
import type { AuditEntryView } from "@/components/admin/types";

type AuditDetailDialogProps = {
  entry: AuditEntryView;
  baseName: string | null;
};

function Snapshot({ label, value }: { label: string; value: unknown }) {
  return (
    <section className="space-y-1.5">
      <h3 className="text-label font-semibold uppercase text-ink-muted">
        {label}
      </h3>
      {value === null ? (
        <p className="text-xs text-ink-muted">No snapshot for this entry.</p>
      ) : (
        <pre className="max-h-64 overflow-auto rounded-md border border-line bg-surface-sunken/60 p-3 font-mono text-xs leading-relaxed text-ink">
          {JSON.stringify(value, null, 2)}
        </pre>
      )}
    </section>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid gap-1 sm:grid-cols-[7rem_1fr] sm:gap-3">
      <dt className="text-label font-semibold uppercase text-ink-muted">
        {label}
      </dt>
      <dd className="min-w-0 break-all font-mono text-xs text-ink">{value}</dd>
    </div>
  );
}

/** Read-only view of one audit row: metadata plus parsed snapshots. */
export function AuditDetailDialog({ entry, baseName }: AuditDetailDialogProps) {
  const [open, setOpen] = useState(false);
  const when = formatDateTime(entry.createdAt);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          aria-label={`View details for ${humanizeEnum(entry.action)} at ${when}`}
        >
          Details
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100svh-3rem)] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="font-normal text-headline">
            {humanizeEnum(entry.action)}
          </DialogTitle>
          <DialogDescription>
            {entry.actorName} · {when} · {entry.entityType}
          </DialogDescription>
        </DialogHeader>

        <dl className="grid gap-2 rounded-md border border-line bg-surface-sunken/40 p-3">
          <DetailRow label="Entry" value={entry.id} />
          <DetailRow label="Action" value={entry.action} />
          <DetailRow
            label="Entity"
            value={`${entry.entityType} · ${entry.entityId}`}
          />
          <DetailRow label="Base" value={baseName ?? "Global"} />
          <DetailRow
            label="Actor"
            value={
              entry.actorId
                ? `${entry.actorName} · ${entry.actorId}`
                : entry.actorName
            }
          />
          <DetailRow label="Correlation" value={entry.correlationId} />
          {entry.ipAddress ? (
            <DetailRow label="IP address" value={entry.ipAddress} />
          ) : null}
          {entry.userAgent ? (
            <DetailRow label="User agent" value={entry.userAgent} />
          ) : null}
          <DetailRow label="Recorded" value={entry.createdAt} />
        </dl>

        <div className="grid gap-4">
          <Snapshot label="Before" value={entry.before} />
          <Snapshot label="After" value={entry.after} />
        </div>
      </DialogContent>
    </Dialog>
  );
}
