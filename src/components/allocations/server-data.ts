import type { AuthContext } from "@/server/authorization/types";
import { getBaseService } from "@/server/modules/bases";
import { getEquipmentTypeService } from "@/server/modules/equipment-catalog";
import type { BaseOption, EquipmentOption } from "./types";

/**
 * Server-side option loaders for the allocation screens. Only server
 * components import this file: the client forms receive plain arrays.
 */

const OPTION_PAGE_SIZE = 100;

export function loadBaseOptions(
  ctx: AuthContext,
  options: { activeOnly?: boolean } = {},
): BaseOption[] {
  const page = getBaseService().list(ctx, {
    page: 1,
    pageSize: OPTION_PAGE_SIZE,
    sortBy: "name",
    sortDir: "asc",
    // The list schema takes query-string values ("true"/"false").
    ...(options.activeOnly ? { isActive: "true" } : {}),
  });
  return page.items.map((base) => ({
    id: base.id,
    code: base.code,
    name: base.name,
    isActive: base.isActive,
  }));
}

export function loadEquipmentOptions(
  options: { activeOnly?: boolean } = {},
): EquipmentOption[] {
  const page = getEquipmentTypeService().list({
    page: 1,
    pageSize: OPTION_PAGE_SIZE,
    sortBy: "name",
    sortDir: "asc",
    ...(options.activeOnly ? { isActive: "true" } : {}),
  });
  return page.items.map((type) => ({
    id: type.id,
    name: type.name,
    category: type.category,
    trackingMode: type.trackingMode,
    unitOfMeasure: type.unitOfMeasure,
    isActive: type.isActive,
  }));
}

export function indexBases(
  bases: readonly BaseOption[],
): Map<string, BaseOption> {
  return new Map(bases.map((base) => [base.id, base]));
}

export function indexEquipment(
  equipment: readonly EquipmentOption[],
): Map<string, EquipmentOption> {
  return new Map(equipment.map((type) => [type.id, type]));
}
