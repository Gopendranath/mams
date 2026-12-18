"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { type FormEvent, useId, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { FilterPanel } from "@/components/domain/filter-panel";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

interface Option {
  id: string;
  label: string;
}

const ALL = "all";

type InventoryFilterBarProps = {
  variant: "balances" | "ledger";
  bases: Option[];
  equipmentTypes: Option[];
  initial: {
    baseId?: string;
    equipmentTypeId?: string;
    includeZero?: boolean;
    from?: string;
    to?: string;
  };
  /** Where "Reset" goes; also the path the filters rewrite. */
  basePath: string;
};

/**
 * URL-driven inventory filters. Only the fields this bar owns are rewritten;
 * ledger kind chips and sort order survive an apply.
 */
export function InventoryFilterBar({
  variant,
  bases,
  equipmentTypes,
  initial,
  basePath,
}: InventoryFilterBarProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  const fromId = useId();
  const toId = useId();
  const baseLabelId = useId();
  const equipmentLabelId = useId();
  const includeZeroId = useId();

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const params = new URLSearchParams(searchParams.toString());
    params.delete("page");

    for (const key of ["baseId", "equipmentTypeId"]) {
      params.delete(key);
      const value = String(form.get(key) ?? ALL);
      if (value !== ALL) params.set(key, value);
    }

    if (variant === "ledger") {
      for (const key of ["from", "to"]) {
        params.delete(key);
        const value = String(form.get(key) ?? "").trim();
        if (value) params.set(key, value);
      }
    }

    if (variant === "balances") {
      params.delete("includeZero");
      if (form.get("includeZero") === "on") {
        params.set("includeZero", "true");
      }
    }

    const query = params.toString();
    startTransition(() => {
      router.push(query ? `${pathname}?${query}` : pathname, {
        scroll: false,
      });
    });
  }

  const activeCount = [
    initial.baseId,
    initial.equipmentTypeId,
    initial.from,
    initial.to,
    initial.includeZero ? "includeZero" : undefined,
  ].filter(Boolean).length;

  return (
    <FilterPanel activeCount={activeCount}>
      <search aria-label="Inventory filters" className="block">
        <form
          onSubmit={handleSubmit}
          className="rounded-xl border border-line bg-surface p-4"
        >
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-[repeat(4,minmax(0,1fr))_auto] xl:items-end">
            {variant === "ledger" ? (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor={fromId}>From</Label>
                  <Input
                    id={fromId}
                    name="from"
                    type="date"
                    defaultValue={initial.from ?? ""}
                    className="h-11 md:h-9"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={toId}>To (exclusive)</Label>
                  <Input
                    id={toId}
                    name="to"
                    type="date"
                    defaultValue={initial.to ?? ""}
                    className="h-11 md:h-9"
                  />
                </div>
              </>
            ) : null}

            <div className="space-y-1.5">
              <span
                id={baseLabelId}
                className="text-sm font-medium leading-none"
              >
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

            {variant === "balances" ? (
              <div className="flex items-center gap-2 sm:col-span-2 xl:col-span-1">
                <input
                  id={includeZeroId}
                  name="includeZero"
                  type="checkbox"
                  defaultChecked={initial.includeZero}
                  className="size-4 rounded border-line-strong accent-field"
                />
                <Label
                  htmlFor={includeZeroId}
                  className="py-3 text-sm font-normal md:py-2"
                >
                  Include zero balances
                </Label>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center gap-2">
              <Button type="submit" disabled={pending} className="h-11 md:h-9">
                {pending ? "Updating…" : "Apply filters"}
              </Button>
              <Button asChild variant="ghost" className="h-11 md:h-9">
                <Link href={basePath}>Reset</Link>
              </Button>
            </div>
          </div>
        </form>
      </search>
    </FilterPanel>
  );
}
