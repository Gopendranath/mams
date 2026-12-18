import { ArrowLeft, ChevronDown, Lock, ScrollText } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { EmptyState } from "@/components/domain/empty-state";
import { PageHeader } from "@/components/domain/page-header";
import {
  formatDay,
  formatInstant,
  formatQuantity,
  shortId,
} from "@/components/purchases/format";
import { PurchaseStatusChip } from "@/components/purchases/purchase-status";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { NotFoundError } from "@/lib/errors";
import { hasPermission } from "@/server/authorization/permissions";
import { withReadTransaction } from "@/server/db/tx";
import { createRuntimePurchaseService } from "@/server/modules/purchases/runtime";
import type {
  PurchaseDetailDto,
  PurchaseItemDto,
} from "@/server/modules/purchases/types";
import { requirePageAuth } from "@/server/session";

export const metadata: Metadata = { title: "Purchase" };

function MetaRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-label font-semibold uppercase text-ink-muted">
        {label}
      </dt>
      <dd className="min-w-0 text-sm text-ink">{children}</dd>
    </div>
  );
}

function TrackingModeBadge({
  mode,
}: {
  mode: PurchaseItemDto["trackingMode"];
}) {
  return (
    <span className="inline-flex items-center rounded-full border border-line px-2 py-[2px] text-[11px] font-medium text-ink-secondary">
      {mode === "QUANTITY" ? "Quantity" : "Serialized"}
    </span>
  );
}

function SerialsDisclosure({
  assets,
}: {
  assets: NonNullable<PurchaseItemDto["assets"]>;
}) {
  return (
    <details className="group max-w-md">
      <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1.5 text-xs font-medium text-field underline-offset-4 hover:underline focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 md:min-h-0 [&::-webkit-details-marker]:hidden">
        <span className="font-mono tabular-nums">{assets.length}</span>
        {assets.length === 1 ? "serial" : "serials"}
        <ChevronDown
          className="size-3.5 transition-transform group-open:rotate-180"
          aria-hidden="true"
        />
      </summary>
      <ul
        aria-label="Serial numbers"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region needs a tab stop to be keyboard scrollable (WCAG 2.1.1).
        tabIndex={0}
        className="mt-2 max-h-56 overflow-y-auto rounded-md border border-line bg-surface-sunken/50 p-2 font-mono text-[11px] text-ink-secondary"
      >
        {assets.map((asset) => (
          <li key={asset.id} className="break-all px-1 py-0.5">
            {asset.serialNumber}
          </li>
        ))}
      </ul>
    </details>
  );
}

const HEAD_CLASSES = "h-10 px-4 text-label font-semibold uppercase";

function PurchaseLines({ purchase }: { purchase: PurchaseDetailDto }) {
  const totalQuantity = purchase.items.reduce(
    (sum, item) => sum + item.quantity,
    0,
  );

  return (
    <section
      aria-labelledby="purchase-lines-heading"
      className="overflow-hidden rounded-xl bg-card shadow-card"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
        <h2
          id="purchase-lines-heading"
          className="text-title font-semibold text-ink"
        >
          Line items
        </h2>
        <p className="text-xs text-ink-muted">
          <span className="font-mono tabular-nums">
            {purchase.items.length}
          </span>{" "}
          {purchase.items.length === 1 ? "line" : "lines"}
        </p>
      </div>

      <div className="hidden md:block">
        <Table containerLabel="Purchase line items">
          <TableCaption className="sr-only">
            Equipment received by this purchase
          </TableCaption>
          <TableHeader className="bg-surface-sunken">
            <TableRow className="border-line hover:bg-transparent">
              <TableHead scope="col" className={`${HEAD_CLASSES} w-12`}>
                Line
              </TableHead>
              <TableHead scope="col" className={HEAD_CLASSES}>
                Equipment
              </TableHead>
              <TableHead scope="col" className={HEAD_CLASSES}>
                Tracking
              </TableHead>
              <TableHead scope="col" className={`${HEAD_CLASSES} text-right`}>
                Quantity
              </TableHead>
              <TableHead scope="col" className={HEAD_CLASSES}>
                Serials
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {purchase.items.map((item) => (
              <TableRow key={item.id} className="border-line">
                <TableCell className="px-4 font-mono text-mono tabular-nums text-ink-muted">
                  {item.lineNo}
                </TableCell>
                <TableCell className="px-4 text-ink">
                  {item.equipmentTypeName}
                </TableCell>
                <TableCell className="px-4">
                  <TrackingModeBadge mode={item.trackingMode} />
                </TableCell>
                <TableCell className="px-4 text-right font-mono text-mono tabular-nums text-ink">
                  {formatQuantity(item.quantity)}
                </TableCell>
                <TableCell className="px-4">
                  {item.assets && item.assets.length > 0 ? (
                    <SerialsDisclosure assets={item.assets} />
                  ) : (
                    <span className="text-ink-muted">-</span>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <ul className="divide-y divide-line md:hidden">
        {purchase.items.map((item) => (
          <li key={item.id} className="flex flex-col gap-2 px-4 py-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-medium text-ink">
                  {item.equipmentTypeName}
                </p>
                <p className="mt-0.5 flex items-center gap-2 font-mono text-[11px] text-ink-muted">
                  Line {item.lineNo}
                  <TrackingModeBadge mode={item.trackingMode} />
                </p>
              </div>
              <p className="shrink-0 font-mono text-sm tabular-nums text-ink">
                {formatQuantity(item.quantity)}
              </p>
            </div>
            {item.assets && item.assets.length > 0 ? (
              <SerialsDisclosure assets={item.assets} />
            ) : null}
          </li>
        ))}
      </ul>

      <div className="flex items-center justify-between gap-3 border-t border-line bg-surface-sunken/40 px-4 py-3">
        <span className="text-label font-semibold uppercase text-ink-muted">
          Total quantity
        </span>
        <span className="font-mono text-title font-medium tabular-nums text-ink">
          {formatQuantity(totalQuantity)}
        </span>
      </div>
    </section>
  );
}

export default async function PurchaseDetailPage(
  props: PageProps<"/purchases/[id]">,
) {
  const [{ id }, auth] = await Promise.all([props.params, requirePageAuth()]);

  if (!hasPermission(auth.user.role, "purchase:read")) {
    return (
      <div className="flex flex-col gap-8">
        <PageHeader
          title="Purchase"
          description="A posted purchase document and its stock effect."
        />
        <div className="rounded-xl bg-card p-6 shadow-card">
          <EmptyState
            icon={Lock}
            title="Purchases are not available to your role"
            description="Ask an Admin if you need access to purchase records."
            action={
              <Button asChild variant="outline">
                <Link href="/purchases">Back to purchases</Link>
              </Button>
            }
          />
        </div>
      </div>
    );
  }

  let purchase: PurchaseDetailDto | null = null;
  try {
    purchase = withReadTransaction((tx) =>
      createRuntimePurchaseService().getById(tx, id, auth),
    );
  } catch (error) {
    // A missing document and an out-of-scope one are the same 404.
    if (!(error instanceof NotFoundError)) throw error;
  }
  if (!purchase) notFound();

  const totalQuantity = purchase.items.reduce(
    (sum, item) => sum + item.quantity,
    0,
  );

  return (
    <div className="flex flex-col gap-6 md:gap-8">
      <div>
        <Button asChild variant="ghost" size="sm" className="-ml-2 h-9">
          <Link href="/purchases">
            <ArrowLeft aria-hidden="true" />
            Purchases
          </Link>
        </Button>
      </div>

      <PageHeader
        title={purchase.reference ?? `Purchase ${shortId(purchase.id)}`}
        description={`${purchase.base.code} · ${purchase.base.name} · ${formatDay(purchase.purchaseDate)}`}
        actions={<PurchaseStatusChip status={purchase.status} />}
      />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <PurchaseLines purchase={purchase} />

        <aside aria-label="Purchase context" className="flex flex-col gap-6">
          <section
            aria-labelledby="purchase-document-heading"
            className="rounded-xl bg-card p-4 shadow-card"
          >
            <h2
              id="purchase-document-heading"
              className="text-label font-semibold uppercase text-ink-muted"
            >
              Document
            </h2>
            <dl className="mt-3 flex flex-col gap-3">
              <MetaRow label="Base">
                {purchase.base.code} · {purchase.base.name}
              </MetaRow>
              <MetaRow label="Purchase date">
                <span className="font-mono text-mono">
                  {formatDay(purchase.purchaseDate)}
                </span>
              </MetaRow>
              <MetaRow label="Reference">
                <span className="font-mono text-mono">
                  {purchase.reference ?? "-"}
                </span>
              </MetaRow>
              <MetaRow label="Status">
                <PurchaseStatusChip status={purchase.status} />
              </MetaRow>
              <MetaRow label="Purchase ID">
                <span className="break-all font-mono text-[11px] text-ink-secondary">
                  {purchase.id}
                </span>
              </MetaRow>
            </dl>
          </section>

          <section
            aria-labelledby="purchase-recorded-heading"
            className="rounded-xl bg-card p-4 shadow-card"
          >
            <h2
              id="purchase-recorded-heading"
              className="text-label font-semibold uppercase text-ink-muted"
            >
              Recorded
            </h2>
            <dl className="mt-3 flex flex-col gap-3">
              <MetaRow label="Recorded by">
                {purchase.recordedBy.displayName}
              </MetaRow>
              <MetaRow label="Recorded at">
                <span className="font-mono text-mono">
                  {formatInstant(purchase.recordedAt)}
                </span>
              </MetaRow>
            </dl>
            <p className="mt-3 border-t border-line pt-3 text-xs text-ink-muted">
              Posted to the ledger: this document added{" "}
              <span className="font-mono tabular-nums text-ink-secondary">
                {formatQuantity(totalQuantity)}
              </span>{" "}
              to on-hand at {purchase.base.code}.
            </p>
            <Button
              asChild
              variant="outline"
              size="sm"
              className="mt-3 h-11 md:h-9"
            >
              <Link href="/audit">
                <ScrollText aria-hidden="true" />
                Open audit log
              </Link>
            </Button>
          </section>
        </aside>
      </div>
    </div>
  );
}
