"use client";

import { X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { FilterPanel } from "@/components/domain/filter-panel";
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

/** Radix Select reserves the empty string, so "All" is a sentinel mapped back. */
const ALL_VALUE = "all";

export interface FilterOption {
  id: string;
  label: string;
}

export interface PurchaseFilterValues {
  from: string;
  to: string;
  baseId: string;
  equipmentTypeId: string;
  q: string;
}

const EMPTY_FILTERS: PurchaseFilterValues = {
  from: "",
  to: "",
  baseId: "",
  equipmentTypeId: "",
  q: "",
};

type PurchaseFiltersProps = {
  bases: FilterOption[];
  equipmentTypes: FilterOption[];
  initial: Partial<PurchaseFilterValues>;
};

const LABEL_CLASSES = "text-label font-semibold uppercase text-ink-secondary";

/**
 * URL-driven filter bar. Collapses behind the shared Filters button on mobile
 * and stays inline from `md` upward. Applying resets to page 1 by rebuilding
 * the query string from the fields.
 */
export function PurchaseFilters({
  bases,
  equipmentTypes,
  initial,
}: PurchaseFiltersProps) {
  const router = useRouter();
  const [values, setValues] = useState<PurchaseFilterValues>({
    from: initial.from ?? "",
    to: initial.to ?? "",
    baseId: initial.baseId ?? "",
    equipmentTypeId: initial.equipmentTypeId ?? "",
    q: initial.q ?? "",
  });

  const activeCount = Object.values(values).filter(
    (value) => value.length > 0,
  ).length;

  function set(key: keyof PurchaseFilterValues, value: string) {
    setValues((current) => ({ ...current, [key]: value }));
  }

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(values)) {
      if (value) params.set(key, value);
    }
    router.push(
      params.size > 0 ? `/purchases?${params.toString()}` : "/purchases",
    );
  }

  function clear() {
    setValues(EMPTY_FILTERS);
    router.push("/purchases");
  }

  function fields(prefix: string) {
    return (
      <div className="grid gap-4 sm:grid-cols-2 xl:flex xl:flex-wrap xl:items-end">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${prefix}-from`} className={LABEL_CLASSES}>
            From
          </Label>
          <Input
            id={`${prefix}-from`}
            type="date"
            value={values.from}
            max={values.to || undefined}
            onChange={(event) => set("from", event.target.value)}
            className="h-11 md:h-9"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${prefix}-to`} className={LABEL_CLASSES}>
            To (exclusive)
          </Label>
          <Input
            id={`${prefix}-to`}
            type="date"
            value={values.to}
            min={values.from || undefined}
            onChange={(event) => set("to", event.target.value)}
            className="h-11 md:h-9"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${prefix}-base`} className={LABEL_CLASSES}>
            Base
          </Label>
          <Select
            value={values.baseId || ALL_VALUE}
            onValueChange={(value) =>
              set("baseId", value === ALL_VALUE ? "" : value)
            }
          >
            <SelectTrigger
              id={`${prefix}-base`}
              className="h-11 w-full md:h-9 md:w-48"
            >
              <SelectValue placeholder="All bases">
                {values.baseId
                  ? (bases.find((base) => base.id === values.baseId)?.label ??
                    values.baseId)
                  : "All bases"}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_VALUE}>All bases</SelectItem>
              {bases.map((base) => (
                <SelectItem key={base.id} value={base.id}>
                  {base.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${prefix}-equipment`} className={LABEL_CLASSES}>
            Equipment
          </Label>
          <Select
            value={values.equipmentTypeId || ALL_VALUE}
            onValueChange={(value) =>
              set("equipmentTypeId", value === ALL_VALUE ? "" : value)
            }
          >
            <SelectTrigger
              id={`${prefix}-equipment`}
              className="h-11 w-full md:h-9 md:w-48"
            >
              <SelectValue placeholder="All equipment">
                {values.equipmentTypeId
                  ? (equipmentTypes.find(
                      (type) => type.id === values.equipmentTypeId,
                    )?.label ?? values.equipmentTypeId)
                  : "All equipment"}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_VALUE}>All equipment</SelectItem>
              {equipmentTypes.map((type) => (
                <SelectItem key={type.id} value={type.id}>
                  {type.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex min-w-0 flex-col gap-1.5 sm:col-span-2 xl:w-56 xl:flex-1">
          <Label htmlFor={`${prefix}-q`} className={LABEL_CLASSES}>
            Reference
          </Label>
          <Input
            id={`${prefix}-q`}
            type="search"
            value={values.q}
            maxLength={100}
            placeholder="Reference contains…"
            onChange={(event) => set("q", event.target.value)}
            className="h-11 md:h-9"
          />
        </div>
        <div className="flex items-center gap-2 sm:col-span-2 xl:col-span-1">
          <Button type="submit" className="h-11 md:h-9">
            Apply filters
          </Button>
          {activeCount > 0 ? (
            <Button
              type="button"
              variant="ghost"
              onClick={clear}
              className="h-11 md:h-9"
            >
              <X aria-hidden="true" />
              Clear
            </Button>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <FilterPanel activeCount={activeCount}>
      <form
        onSubmit={apply}
        aria-label="Filter purchases"
        className="rounded-xl bg-card p-4 shadow-card"
      >
        {fields("purchase-filters")}
      </form>
    </FilterPanel>
  );
}
