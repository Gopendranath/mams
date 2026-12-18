import type { BaseScope } from "@/server/authorization/types";
import type { BaseScopeFilter } from "@/server/authorization/scope";
import type { Tx } from "@/server/db/tx";
import * as baseRepository from "@/server/modules/bases/repository";
import type {
  ActiveBase,
  BaseRow,
  BaseService,
} from "@/server/modules/bases/types";
import type {
  ActiveEquipmentType,
  EquipmentTypeRow,
  EquipmentTypeService,
} from "@/server/modules/equipment-catalog/types";

/**
 * Read-only facade over the master-data services (LLD 03 §6.2). Downstream
 * modules call it inside their own transaction; it never writes and never
 * opens a transaction.
 */
export interface CatalogReader {
  /** Base lookup for historical documents: null when missing, inactive returned. */
  getBase(tx: Tx, id: string): BaseRow | null;
  /** Historical documents: null when missing; inactive rows are returned. */
  getEquipmentType(tx: Tx, id: string): EquipmentTypeRow | null;
  /** One query for a line set; map keyed by id. */
  getEquipmentTypes(
    tx: Tx,
    ids: readonly string[],
  ): Map<string, EquipmentTypeRow>;
  /** Throws NotFoundError, or ValidationError when the base is inactive. */
  requireActiveBase(tx: Tx, id: string): ActiveBase;
  /** Throws NotFoundError, or ValidationError when the type is inactive. */
  requireActiveEquipmentType(tx: Tx, id: string): ActiveEquipmentType;
  /** Dropdown data for a base scope already resolved by LLD 02. */
  listActiveBases(tx: Tx, scope: BaseScope): BaseRow[];
}

export interface CatalogReaderDeps {
  bases: BaseService;
  equipment: EquipmentTypeService;
}

function toScopeFilter(scope: BaseScope): BaseScopeFilter {
  return scope.kind === "all"
    ? { kind: "all" }
    : { kind: "in", baseIds: [...scope.baseIds].sort() };
}

export function createCatalogReader(deps: CatalogReaderDeps): CatalogReader {
  return {
    getBase: (tx, id) => deps.bases.getById(tx, id),
    getEquipmentType: (tx, id) => deps.equipment.getById(tx, id),
    getEquipmentTypes: (tx, ids) => deps.equipment.getMany(tx, ids),
    requireActiveBase: (tx, id) => deps.bases.requireActiveBase(tx, id),
    requireActiveEquipmentType: (tx, id) =>
      deps.equipment.requireActiveEquipmentType(tx, id),
    // BaseService's interface has no list-active method, so this read goes
    // through the owning repository; it stays scoped in SQL, never in memory.
    listActiveBases: (tx, scope) =>
      baseRepository.list(
        tx,
        { isActive: true, scope: toScopeFilter(scope) },
        { column: "name", direction: "asc" },
      ),
  };
}
