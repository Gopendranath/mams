import Link from "next/link";
import { FilterPanel } from "@/components/domain/filter-panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ExpenditureFilters } from "./filters";
import { FilterField } from "./filter-field";
import { FilterSelect } from "./filter-select";
import type { BaseOption, EquipmentOption } from "./types";

type ExpendituresFiltersProps = {
  bases: BaseOption[];
  equipment: EquipmentOption[];
  filters: ExpenditureFilters;
};

/** URL-driven filters for the expenditure ledger. */
export function ExpendituresFilters({
  bases,
  equipment,
  filters,
}: ExpendituresFiltersProps) {
  const { values } = filters;
  const activeCount = Object.values(values).filter(Boolean).length;

  return (
    <FilterPanel activeCount={activeCount}>
      <div className="space-y-2">
        <search aria-label="Filter expenditures" className="block">
          <form
            action="/expenditures"
            method="get"
            className="rounded-xl border border-line bg-card p-4"
          >
            <div className="grid gap-3 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-end">
              <FilterField
                id="expenditure-filter-q"
                label="Search"
                className="lg:min-w-52 lg:flex-1"
              >
                <Input
                  id="expenditure-filter-q"
                  name="q"
                  type="search"
                  defaultValue={values.q}
                  placeholder="Reason"
                  autoComplete="off"
                  className="h-11 md:h-9"
                />
              </FilterField>
              <FilterField id="expenditure-filter-base" label="Base">
                <FilterSelect
                  id="expenditure-filter-base"
                  name="baseId"
                  defaultValue={values.baseId}
                  allLabel="All bases"
                  options={bases.map((base) => ({
                    value: base.id,
                    label: `${base.name} (${base.code})`,
                  }))}
                />
              </FilterField>
              <FilterField id="expenditure-filter-equipment" label="Equipment">
                <FilterSelect
                  id="expenditure-filter-equipment"
                  name="equipmentTypeId"
                  defaultValue={values.equipmentTypeId}
                  allLabel="All equipment"
                  options={equipment.map((type) => ({
                    value: type.id,
                    label: type.name,
                  }))}
                />
              </FilterField>
              <FilterField id="expenditure-filter-from" label="From">
                <Input
                  id="expenditure-filter-from"
                  name="from"
                  type="date"
                  defaultValue={values.from}
                  className="h-11 md:h-9"
                />
              </FilterField>
              <FilterField id="expenditure-filter-to" label="To">
                <Input
                  id="expenditure-filter-to"
                  name="to"
                  type="date"
                  defaultValue={values.to}
                  className="h-11 md:h-9"
                />
              </FilterField>
              <div className="flex flex-wrap items-center gap-2">
                <Button type="submit" className="min-h-11 md:min-h-9">
                  Apply filters
                </Button>
                {filters.active ? (
                  <Button
                    asChild
                    variant="ghost"
                    className="min-h-11 md:min-h-9"
                  >
                    <Link href="/expenditures">Clear</Link>
                  </Button>
                ) : null}
              </div>
            </div>
          </form>
        </search>
        <p className="text-xs text-ink-muted">
          Dates are inclusive and match the expenditure&apos;s business date.
        </p>
        {filters.rangeInvalid ? (
          <p role="status" className="text-xs font-medium text-warn">
            End date ignored: it must be on or after the start date.
          </p>
        ) : null}
      </div>
    </FilterPanel>
  );
}
