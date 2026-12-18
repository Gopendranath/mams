import { ArrowLeft, ArrowRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { PageHeader } from "@/components/domain/page-header";
import { StatusChip } from "@/components/domain/status-chip";
import { AccessRestricted } from "@/components/transfers/access-restricted";
import { CopyableId } from "@/components/transfers/copyable-id";
import {
  formatBusinessDate,
  formatDateTime,
  formatQuantity,
  pluralize,
  shortId,
} from "@/components/transfers/format";
import { TransferActions } from "@/components/transfers/transfer-actions";
import { TransferItems } from "@/components/transfers/transfer-items";
import { TransferLifecycle } from "@/components/transfers/transfer-lifecycle";
import { Button } from "@/components/ui/button";
import { hasPermission } from "@/server/authorization/permissions";
import type { BaseRef } from "@/server/modules/transfers/types";
import { requirePageAuth } from "@/server/session";
import { loadTransferDetail } from "../_lib/data";

export const metadata: Metadata = { title: "Transfer" };

function BaseBlock({ label, base }: { label: string; base: BaseRef }) {
  return (
    <div className="min-w-0 flex-1">
      <p className="text-label font-semibold uppercase text-ink-muted">
        {label}
      </p>
      <p className="mt-1 font-mono text-mono text-ink-secondary">{base.code}</p>
      <p className="truncate text-sm font-medium text-ink">{base.name}</p>
    </div>
  );
}

function Stat({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone?: "warn";
}) {
  return (
    <div>
      <dt className="text-label font-semibold uppercase text-ink-muted">
        {label}
      </dt>
      <dd
        className={
          tone === "warn" && value > 0
            ? "mt-1 font-heading text-2xl text-warn tabular-nums"
            : "mt-1 font-heading text-2xl text-ink tabular-nums"
        }
      >
        {formatQuantity(value)}
      </dd>
    </div>
  );
}

function MetaRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-0.5">
      <dt className="text-label font-semibold uppercase text-ink-muted">
        {label}
      </dt>
      <dd className="min-w-0 text-sm text-ink-secondary">{children}</dd>
    </div>
  );
}

export default async function TransferDetailPage({
  params,
}: PageProps<"/transfers/[id]">) {
  const ctx = await requirePageAuth();
  if (!hasPermission(ctx.user.role, "transfer:read")) {
    return <AccessRestricted />;
  }

  const { id } = await params;
  const transfer = loadTransferDetail(ctx, id);
  if (!transfer) notFound();

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4">
        <Button
          asChild
          variant="ghost"
          size="sm"
          className="-ml-2 self-start text-ink-muted"
        >
          <Link href="/transfers">
            <ArrowLeft aria-hidden="true" />
            Transfers
          </Link>
        </Button>
        <PageHeader
          title={`Transfer ${shortId(transfer.id)}`}
          description={`${transfer.sourceBase.name} to ${transfer.destinationBase.name}, created ${formatBusinessDate(transfer.createdAt.slice(0, 10))}.`}
          actions={<TransferActions transfer={transfer} />}
        />
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-6">
          <section
            aria-labelledby="transfer-route-heading"
            className="rounded-xl bg-card p-5 shadow-card"
          >
            <h2 id="transfer-route-heading" className="sr-only">
              Route and quantities
            </h2>
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-6">
              <BaseBlock label="From" base={transfer.sourceBase} />
              <ArrowRight
                className="hidden size-4 shrink-0 text-ink-muted sm:block"
                aria-hidden="true"
              />
              <BaseBlock label="To" base={transfer.destinationBase} />
            </div>
            <dl className="mt-5 grid grid-cols-3 gap-3 border-t border-line pt-4">
              <Stat label="Lines" value={transfer.itemCount} />
              <Stat label="Total quantity" value={transfer.totalQuantity} />
              <Stat
                label="In transit"
                value={transfer.inTransitQuantity}
                tone="warn"
              />
            </dl>
          </section>

          <section
            aria-labelledby="transfer-items-heading"
            className="overflow-hidden rounded-xl bg-card shadow-card"
          >
            <div className="flex flex-wrap items-end justify-between gap-3 p-5 pb-3">
              <h2
                id="transfer-items-heading"
                className="text-title font-semibold text-ink"
              >
                Items
              </h2>
              <p className="text-xs text-ink-muted">
                <span className="font-mono tabular-nums">
                  {formatQuantity(transfer.items.length)}
                </span>{" "}
                {pluralize(transfer.items.length, "line")} ·{" "}
                <span className="font-mono tabular-nums">
                  {formatQuantity(transfer.totalQuantity)}
                </span>{" "}
                total
              </p>
            </div>
            <TransferItems items={transfer.items} />
          </section>

          {transfer.notes ? (
            <section
              aria-labelledby="transfer-notes-heading"
              className="rounded-xl bg-card p-5 shadow-card"
            >
              <h2
                id="transfer-notes-heading"
                className="text-title font-semibold text-ink"
              >
                Notes
              </h2>
              <p className="mt-2 text-sm whitespace-pre-line text-ink-secondary">
                {transfer.notes}
              </p>
            </section>
          ) : null}
        </div>

        <div className="flex min-w-0 flex-col gap-6">
          <TransferLifecycle transfer={transfer} />

          <section
            aria-labelledby="transfer-record-heading"
            className="rounded-xl bg-card p-5 shadow-card"
          >
            <div className="flex items-center justify-between gap-3">
              <h2
                id="transfer-record-heading"
                className="text-title font-semibold text-ink"
              >
                Record
              </h2>
              <StatusChip kind="transfer" status={transfer.status} />
            </div>
            <dl className="mt-4 grid gap-3">
              <MetaRow label="Transfer ID">
                <CopyableId id={transfer.id} label="transfer ID" />
              </MetaRow>
              <MetaRow label="Created">
                {transfer.createdBy.displayName} ·{" "}
                {formatDateTime(transfer.createdAt)}
              </MetaRow>
              {transfer.dispatchedAt ? (
                <MetaRow label="Dispatched">
                  {transfer.dispatchedBy?.displayName ?? "Unknown"} ·{" "}
                  {formatDateTime(transfer.dispatchedAt)}
                  {transfer.dispatchDate
                    ? ` · ${formatBusinessDate(transfer.dispatchDate)}`
                    : ""}
                </MetaRow>
              ) : null}
              {transfer.receivedAt ? (
                <MetaRow label="Received">
                  {transfer.receivedBy?.displayName ?? "Unknown"} ·{" "}
                  {formatDateTime(transfer.receivedAt)}
                  {transfer.receiveDate
                    ? ` · ${formatBusinessDate(transfer.receiveDate)}`
                    : ""}
                </MetaRow>
              ) : null}
              {transfer.cancelledAt ? (
                <MetaRow label="Cancelled">
                  {transfer.cancelledBy?.displayName ?? "Unknown"} ·{" "}
                  {formatDateTime(transfer.cancelledAt)}
                </MetaRow>
              ) : null}
              {transfer.reversedAt ? (
                <MetaRow label="Reversed">
                  {transfer.reversedBy?.displayName ?? "Unknown"} ·{" "}
                  {formatDateTime(transfer.reversedAt)}
                </MetaRow>
              ) : null}
              <MetaRow label="Draft version">
                <span className="font-mono tabular-nums">
                  {transfer.version}
                </span>
              </MetaRow>
            </dl>
          </section>
        </div>
      </div>
    </div>
  );
}
