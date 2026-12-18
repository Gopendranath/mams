import { auditService } from "@/server/modules/audit/audit.service";
import { createEquipmentTypeService } from "./service";
import type { EquipmentTypeService } from "./types";

let service: EquipmentTypeService | undefined;

/** Process-wide equipment catalog service for routes and the catalog reader. */
export function getEquipmentTypeService(): EquipmentTypeService {
  service ??= createEquipmentTypeService({ audit: auditService });
  return service;
}

export { createEquipmentTypeService } from "./service";
export type { EquipmentTypeServiceDeps } from "./service";
export type {
  ActiveEquipmentType,
  EquipmentTypeDto,
  EquipmentTypeListQuery,
  EquipmentTypeRow,
  EquipmentTypeService,
} from "./types";
