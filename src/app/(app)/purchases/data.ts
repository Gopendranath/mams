import type { BaseOption, EquipmentOption } from "@/components/purchases/types";
import type { AuthContext } from "@/server/authorization/types";
import { getBaseService } from "@/server/modules/bases";
import { getEquipmentTypeService } from "@/server/modules/equipment-catalog";

/**
 * Server-only option loaders for the purchases screens. Every service call
 * opens its own read transaction, so never call these from inside one.
 */

const PAGE_SIZE = 100;
const MAX_PAGES = 100;

export function listAllBases(auth: AuthContext): BaseOption[] {
  const service = getBaseService();
  const bases: BaseOption[] = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const result = service.list(auth, {
      page,
      pageSize: PAGE_SIZE,
      sortBy: "name",
      sortDir: "asc",
    });
    for (const base of result.items) {
      bases.push({
        id: base.id,
        code: base.code,
        name: base.name,
        isActive: base.isActive,
      });
    }
    if (bases.length >= result.meta.total || result.items.length === 0) break;
  }
  return bases;
}

export function listAllEquipmentTypes(): EquipmentOption[] {
  const service = getEquipmentTypeService();
  const types: EquipmentOption[] = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const result = service.list({
      page,
      pageSize: PAGE_SIZE,
      sortBy: "name",
      sortDir: "asc",
    });
    for (const type of result.items) {
      types.push({
        id: type.id,
        name: type.name,
        trackingMode: type.trackingMode,
        unitOfMeasure: type.unitOfMeasure,
        category: type.category,
        isActive: type.isActive,
      });
    }
    if (types.length >= result.meta.total || result.items.length === 0) break;
  }
  return types;
}
