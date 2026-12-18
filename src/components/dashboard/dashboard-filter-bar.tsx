"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { type FormEvent, useId, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export interface FilterOption {
  id: string;
  label: string;
}

const ALL = "all";

type DashboardFilterBarProps = {
  bases: FilterOption[];
  equipmentTypes: FilterOption[];
  /** Resolved period, so the controls always show what is being read. */
  initial: {
    from: string;
    to: string;
    baseId?: string;
    equipmentTypeId?: string;
  };
};

/**
 * URL-driven dashboard filters. Applying rewrites the search params and lets
 * the server component re-read; nothing is filtered in the browser.
 */
export function DashboardFilterBar({
  bases,
  equipmentTypes,
  initial,
}: DashboardFilterBarProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  const fromId = useId();
  const toId = useId();
  const baseLabelId = useId();
  const equipmentLabelId = useId();
  const periodHelpId = useId();

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const params = new URLSearchParams(searchParams.toString());

    for (const key of ["from", "to", "baseId", "equipmentTypeId", "page"]) {
      params.delete(key);
    }
    const from = String(form.get("from") ?? "").trim();
    const to = String(form.get("to") ?? "").trim();
    const baseId = String(form.get("baseId") ?? ALL);
    const equipmentTypeId = String(form.get("equipmentTypeId") ?? ALL);
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    if (baseId !== ALL) params.set("baseId", baseId);
    if (equipmentTypeId !== ALL) {
      params.set("equipmentTypeId", equipmentTypeId);
    }

    const query = params.toString();
    startTransition(() => {
      router.push(query ? `${pathname}?${query}` : pathname, {
        scroll: false,
      });
    });
  }

  const hasFilters = Boolean(
    initial.baseId || initial.equipmentTypeId || searchParams.get("from"),
  );

  return (
    <search aria-label="Dashboard filters" className="block">
      <form
        onSubmit={handleSubmit}
        className="rounded-xl border border-line bg-surface p-4"
      >
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-[repeat(4,minmax(0,1fr))_auto] xl:items-end">
          <div className="space-y-1.5">
            <Label htmlFor={fromId}>From</Label>
            <Input
              id={fromId}
              name="from"
              type="date"
              defaultValue={initial.from}
              aria-describedby={periodHelpId}
              className="h-11 md:h-9"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={toId}>To (exclusive)</Label>
            <Input
              id={toId}
              name="to"
              type="date"
              defaultValue={initial.to}
              aria-describedby={periodHelpId}
              className="h-11 md:h-9"
            />
          </div>
          <div className="space-y-1.5">
            <span id={baseLabelId} className="text-sm font-medium leading-none">
              Base
            </span>
            <Select name="baseId" defaultValue={initial.baseId ?? ALL}>
              <SelectTrigger
                aria-labelledby={baseLabelId}
                className="h-11 w-full md:h-9"
              >
                <SelectValue placeholder="All bases" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All bases</SelectItem>
                {bases.map((base) => (
                  <SelectItem key={base.id} value={base.id}>
                    {base.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <span
              id={equipmentLabelId}
              className="text-sm font-medium leading-none"
            >
              Equipment
            </span>
            <Select
              name="equipmentTypeId"
              defaultValue={initial.equipmentTypeId ?? ALL}
            >
              <SelectTrigger
                aria-labelledby={equipmentLabelId}
                className="h-11 w-full md:h-9"
              >
                <SelectValue placeholder="All equipment" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All equipment</SelectItem>
                {equipmentTypes.map((equipment) => (
                  <SelectItem key={equipment.id} value={equipment.id}>
                    {equipment.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" disabled={pending} className="h-11 md:h-9">
              {pending ? "Updating…" : "Apply filters"}
            </Button>
            {hasFilters ? (
              <Button asChild variant="ghost" className="h-11 md:h-9">
                <Link href={pathname}>Reset</Link>
              </Button>
            ) : null}
          </div>
        </div>
        <p id={periodHelpId} className="mt-3 text-xs text-ink-muted">
          The period is half-open: the From date is included and the To date is
          not. Empty dates fall back to the current month to date.
        </p>
      </form>
    </search>
  );
}
