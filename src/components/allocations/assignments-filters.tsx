import Link from "next/link";
import { FilterPanel } from "@/components/domain/filter-panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { AssignmentFilters } from "./filters";
import { FilterField } from "./filter-field";
import { FilterSelect } from "./filter-select";
import type { BaseOption } from "./types";

type AssignmentsFiltersProps = {
  bases: BaseOption[];
  filters: AssignmentFilters;
};

/**
 * Plain GET form: filters live in the URL, work without JavaScript, and the
 * server component does the querying.
 */
export function AssignmentsFilters({
  bases,
  filters,
}: AssignmentsFiltersProps) {
  const { values } = filters;
  const activeCount = Object.values(values).filter(Boolean).length;

  return (
    <FilterPanel activeCount={activeCount}>
      <div className="space-y-2">
        <search aria-label="Filter assignments" className="block">
          <form
            action="/assignments"
            method="get"
            className="rounded-xl border border-line bg-card p-4"
          >
            <div className="grid gap-3 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-end">
              <FilterField
                id="assignment-filter-q"
                label="Search"
                className="lg:min-w-56 lg:flex-1"
              >
                <Input
                  id="assignment-filter-q"
                  name="q"
                  type="search"
                  defaultValue={values.q}
                  placeholder="Name, service number or unit"
                  autoComplete="off"
                  spellCheck={false}
                  className="h-11 md:h-9"
                />
              </FilterField>
              <FilterField id="assignment-filter-base" label="Base">
                <FilterSelect
                  id="assignment-filter-base"
                  name="baseId"
                  defaultValue={values.baseId}
                  allLabel="All bases"
                  options={bases.map((base) => ({
                    value: base.id,
                    label: `${base.name} (${base.code})`,
                  }))}
                />
              </FilterField>
              <FilterField id="assignment-filter-status" label="Status">
                <FilterSelect
                  id="assignment-filter-status"
                  name="status"
                  defaultValue={values.status}
                  allLabel="All statuses"
                  options={[
                    { value: "OPEN", label: "Open" },
                    {
                      value: "PARTIALLY_RETURNED",
                      label: "Partially returned",
                    },
                    { value: "RETURNED", label: "Returned" },
                  ]}
                />
              </FilterField>
              <FilterField id="assignment-filter-from" label="From">
                <Input
                  id="assignment-filter-from"
                  name="from"
                  type="date"
                  defaultValue={values.from}
                  className="h-11 md:h-9"
                />
              </FilterField>
              <FilterField id="assignment-filter-to" label="To">
                <Input
                  id="assignment-filter-to"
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
                    <Link href="/assignments">Clear</Link>
                  </Button>
                ) : null}
              </div>
            </div>
          </form>
        </search>
        <p className="text-xs text-ink-muted">
          Dates are inclusive and match the assignment&apos;s business date.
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
