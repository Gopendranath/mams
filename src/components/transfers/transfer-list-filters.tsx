"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, type ReactNode, useState, useTransition } from "react";
import { ChevronDown, RotateCcw, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  TRANSFER_STATUSES,
  TRANSFER_STATUS_LABELS,
} from "@/components/transfers/format";
import type { BaseOption } from "@/components/transfers/types";
import type { TransferListQuery } from "@/app/(app)/transfers/_lib/search-params";

type TransferListFiltersProps = {
  bases: BaseOption[];
  query: TransferListQuery;
};

const ALL = "ALL";

function FilterLabel({ id, children }: { id: string; children: string }) {
  return (
    <span id={id} className="text-label font-semibold uppercase text-ink-muted">
      {children}
    </span>
  );
}

function activeFilterCount(query: TransferListQuery): number {
  const active = [
    Boolean(query.status),
    Boolean(query.baseId),
    query.direction !== "any",
    query.dateField !== "created",
    Boolean(query.from),
    Boolean(query.to),
  ];
  return active.filter(Boolean).length;
}

function buildFilterParams(data: FormData): URLSearchParams {
  const params = new URLSearchParams();

  const status = String(data.get("status") ?? ALL);
  const baseId = String(data.get("baseId") ?? ALL);
  const direction = String(data.get("direction") ?? "any");
  const dateField = String(data.get("dateField") ?? "created");
  const from = String(data.get("from") ?? "");
  const to = String(data.get("to") ?? "");

  if (status !== ALL) params.set("status", status);
  if (baseId !== ALL) params.set("baseId", baseId);
  if (direction !== "any") params.set("direction", direction);
  if (dateField !== "created") params.set("dateField", dateField);
  if (from) params.set("from", from);
  if (to) params.set("to", to);

  return params;
}

function useTransferFilters() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [resetKey, setResetKey] = useState(0);
  const [expanded, setExpanded] = useState(false);

  function apply(params: URLSearchParams) {
    const search = params.toString();
    startTransition(() => {
      router.push(search ? `/transfers?${search}` : "/transfers");
    });
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    apply(buildFilterParams(new FormData(event.currentTarget)));
  }

  function toggleExpanded() {
    setExpanded((value) => !value);
  }

  function reset() {
    setResetKey((key) => key + 1);
    apply(new URLSearchParams());
  }

  return { pending, resetKey, expanded, handleSubmit, toggleExpanded, reset };
}

function ActiveFilterBadge({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <span className="rounded-full bg-field-soft px-2 py-0.5 text-label font-semibold uppercase text-field-deep">
      {count} active
    </span>
  );
}

function UpdatingStatus({ pending }: { pending: boolean }) {
  if (!pending) return <span role="status" className="sr-only" />;
  return (
    <>
      <span
        aria-hidden="true"
        className="rounded-full bg-signal-soft px-2.5 py-[3px] text-label font-semibold uppercase text-signal"
      >
        Updating…
      </span>
      <span role="status" className="sr-only">
        Updating filters
      </span>
    </>
  );
}

function FilterToggle({
  expanded,
  onToggle,
}: {
  expanded: boolean;
  onToggle: () => void;
}) {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="h-11 md:hidden"
      aria-expanded={expanded}
      aria-controls="transfer-filters-body"
      onClick={onToggle}
    >
      {expanded ? "Hide filters" : "Show filters"}
      <ChevronDown
        aria-hidden="true"
        className={cn(
          "transition-transform motion-reduce:transition-none",
          expanded && "rotate-180",
        )}
      />
    </Button>
  );
}

function FilterField({
  id,
  label,
  children,
}: {
  id: string;
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="grid gap-1.5">
      <FilterLabel id={id}>{label}</FilterLabel>
      {children}
    </div>
  );
}

function StatusFilter({ query }: { query: TransferListQuery }) {
  return (
    <FilterField id="filter-status" label="Status">
      <Select name="status" defaultValue={query.status ?? ALL}>
        <SelectTrigger
          aria-labelledby="filter-status"
          className="h-11 w-full md:h-8"
        >
          <SelectValue placeholder="Any status" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>Any status</SelectItem>
          {TRANSFER_STATUSES.map((status) => (
            <SelectItem key={status} value={status}>
              {TRANSFER_STATUS_LABELS[status]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </FilterField>
  );
}

function BaseFilter({
  bases,
  query,
}: {
  bases: BaseOption[];
  query: TransferListQuery;
}) {
  return (
    <FilterField id="filter-base" label="Base">
      <Select name="baseId" defaultValue={query.baseId ?? ALL}>
        <SelectTrigger
          aria-labelledby="filter-base"
          className="h-11 w-full md:h-8"
          disabled={bases.length === 0}
        >
          <SelectValue
            placeholder={bases.length === 0 ? "No bases in scope" : "Any base"}
          />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>Any base</SelectItem>
          {bases.map((base) => (
            <SelectItem key={base.id} value={base.id}>
              {base.code} · {base.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </FilterField>
  );
}

function DirectionFilter({ query }: { query: TransferListQuery }) {
  return (
    <FilterField id="filter-direction" label="Direction">
      <Select name="direction" defaultValue={query.direction}>
        <SelectTrigger
          aria-labelledby="filter-direction"
          className="h-11 w-full md:h-8"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="any">Any direction</SelectItem>
          <SelectItem value="out">Outbound (source)</SelectItem>
          <SelectItem value="in">Inbound (destination)</SelectItem>
        </SelectContent>
      </Select>
    </FilterField>
  );
}

function DateFieldFilter({ query }: { query: TransferListQuery }) {
  return (
    <FilterField id="filter-date-field" label="Date field">
      <Select name="dateField" defaultValue={query.dateField}>
        <SelectTrigger
          aria-labelledby="filter-date-field"
          className="h-11 w-full md:h-8"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="created">Created</SelectItem>
          <SelectItem value="dispatched">Dispatched</SelectItem>
          <SelectItem value="received">Received</SelectItem>
        </SelectContent>
      </Select>
    </FilterField>
  );
}

function DateRangeFilters({ query }: { query: TransferListQuery }) {
  return (
    <>
      <div className="grid gap-1.5">
        <label
          htmlFor="filter-from"
          className="text-label font-semibold uppercase text-ink-muted"
        >
          From
        </label>
        <Input
          id="filter-from"
          name="from"
          type="date"
          defaultValue={query.from ?? ""}
          max={query.to}
          className="h-11 md:h-8"
        />
      </div>

      <div className="grid gap-1.5">
        <label
          htmlFor="filter-to"
          className="text-label font-semibold uppercase text-ink-muted"
        >
          To
        </label>
        <Input
          id="filter-to"
          name="to"
          type="date"
          defaultValue={query.to ?? ""}
          min={query.from}
          className="h-11 md:h-8"
        />
      </div>
    </>
  );
}

function FilterActions({
  pending,
  onReset,
}: {
  pending: boolean;
  onReset: () => void;
}) {
  return (
    <div className="flex flex-wrap items-end gap-2 sm:col-span-2 lg:col-span-4 xl:col-span-6">
      <Button type="submit" className="h-11 md:h-8" disabled={pending}>
        Apply filters
      </Button>
      <Button
        type="button"
        variant="ghost"
        className="h-11 md:h-8"
        disabled={pending}
        onClick={onReset}
      >
        <RotateCcw aria-hidden="true" />
        Reset
      </Button>
      <p className="text-xs text-ink-muted">
        Dates are half-open: from is included, to is excluded.
      </p>
    </div>
  );
}

function FilterForm({
  bases,
  query,
  resetKey,
  expanded,
  pending,
  onSubmit,
  onReset,
}: {
  bases: BaseOption[];
  query: TransferListQuery;
  resetKey: number;
  expanded: boolean;
  pending: boolean;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onReset: () => void;
}) {
  return (
    <search aria-label="Filter transfers">
      <form
        key={resetKey}
        id="transfer-filters-body"
        onSubmit={onSubmit}
        className={cn(
          "grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6",
          !expanded && "hidden md:grid",
        )}
      >
        <StatusFilter query={query} />
        <BaseFilter bases={bases} query={query} />
        <DirectionFilter query={query} />
        <DateFieldFilter query={query} />
        <DateRangeFilters query={query} />
        <FilterActions pending={pending} onReset={onReset} />
      </form>
    </search>
  );
}

/**
 * URL-driven filter bar: the server component re-reads the URL, so the
 * applied state is always the authoritative one (DESIGN.md §11).
 */
export function TransferListFilters({
  bases,
  query,
}: TransferListFiltersProps) {
  const filters = useTransferFilters();

  return (
    <section
      aria-labelledby="transfer-filters-heading"
      className="rounded-xl bg-card p-4 shadow-card"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2
          id="transfer-filters-heading"
          className="flex flex-wrap items-center gap-2 text-title font-semibold text-ink"
        >
          <SlidersHorizontal
            className="size-4 text-ink-muted"
            aria-hidden="true"
          />
          Filters
          <ActiveFilterBadge count={activeFilterCount(query)} />
        </h2>
        <div className="flex items-center gap-2">
          <UpdatingStatus pending={filters.pending} />
          <FilterToggle
            expanded={filters.expanded}
            onToggle={filters.toggleExpanded}
          />
        </div>
      </div>

      <FilterForm
        bases={bases}
        query={query}
        resetKey={filters.resetKey}
        expanded={filters.expanded}
        pending={filters.pending}
        onSubmit={filters.handleSubmit}
        onReset={filters.reset}
      />
    </section>
  );
}
