import type { BaseScope } from "@/server/authorization/types";
import { withReadTransaction } from "@/server/db/tx";
import { getCatalogReader } from "@/server/modules/catalog";
import { getEquipmentTypeService } from "@/server/modules/equipment-catalog";
import type { FilterOption } from "./dashboard-filter-bar";

/**
 * Dropdown data for the dashboard filter bar: active bases inside the
 * caller's scope and the active equipment catalog. The catalog is global, so
 * it is read through its service instead of an ad-hoc SQL query.
 */
export function loadBaseFilterOptions(scope: BaseScope): FilterOption[] {
  return withReadTransaction((tx) =>
    getCatalogReader()
      .listActiveBases(tx, scope)
      .map((base) => ({ id: base.id, label: `${base.code} · ${base.name}` })),
  );
}

export function loadEquipmentFilterOptions(): FilterOption[] {
  const service = getEquipmentTypeService();
  const options: FilterOption[] = [];
  for (let page = 1; page <= 20; page += 1) {
    const result = service.list({
      page,
      pageSize: 100,
      isActive: "true",
      sortBy: "name",
      sortDir: "asc",
    });
    for (const item of result.items) {
      options.push({ id: item.id, label: item.name });
    }
    if (options.length >= result.meta.total) break;
  }
  return options;
}
