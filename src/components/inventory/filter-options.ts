import type { BaseScope } from "@/server/authorization/types";
import { withReadTransaction } from "@/server/db/tx";
import { getCatalogReader } from "@/server/modules/catalog";
import { getEquipmentTypeService } from "@/server/modules/equipment-catalog";

export interface BaseOption {
  id: string;
  label: string;
}

export interface EquipmentOption {
  id: string;
  label: string;
  trackingMode: "QUANTITY" | "SERIALIZED";
  unitOfMeasure: string;
}

/** Active bases inside the caller's resolved scope, for filter controls. */
export function loadBaseOptions(scope: BaseScope): BaseOption[] {
  return withReadTransaction((tx) =>
    getCatalogReader()
      .listActiveBases(tx, scope)
      .map((base) => ({ id: base.id, label: `${base.code} · ${base.name}` })),
  );
}

/**
 * Every active equipment type, read through its service in bounded pages.
 * Used by the filter bars and by the Admin adjustment form.
 */
export function loadEquipmentOptions(): EquipmentOption[] {
  const service = getEquipmentTypeService();
  const options: EquipmentOption[] = [];
  for (let page = 1; page <= 20; page += 1) {
    const result = service.list({
      page,
      pageSize: 100,
      isActive: "true",
      sortBy: "name",
      sortDir: "asc",
    });
    for (const item of result.items) {
      options.push({
        id: item.id,
        label: item.name,
        trackingMode: item.trackingMode,
        unitOfMeasure: item.unitOfMeasure,
      });
    }
    if (options.length >= result.meta.total) break;
  }
  return options;
}
