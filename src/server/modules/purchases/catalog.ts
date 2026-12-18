import type { Tx } from "@/server/db/tx";
import { getCatalogReader } from "@/server/modules/catalog";
import type { ActiveBase } from "@/server/modules/bases/types";
import type { EquipmentTypeRow } from "@/server/modules/equipment-catalog/types";

/**
 * LLD 03 adapter for the purchases module. Purchases consumes only two
 * `CatalogReader` operations (LLD 03 §6.2); this file narrows the merged
 * reader to exactly those and adds no behavior of its own.
 */

export type { ActiveBase, EquipmentTypeRow };

export interface CatalogReader {
  /** One query for a line set; map keyed by id. Missing ids are absent. */
  getEquipmentTypes(
    tx: Tx,
    ids: readonly string[],
  ): Map<string, EquipmentTypeRow>;
  /** Throws `NotFoundError` when missing, `ValidationError` when inactive. */
  requireActiveBase(tx: Tx, id: string): ActiveBase;
}

export const catalogReader: CatalogReader = {
  getEquipmentTypes(tx, ids) {
    return getCatalogReader().getEquipmentTypes(tx, ids);
  },
  requireActiveBase(tx, id) {
    return getCatalogReader().requireActiveBase(tx, id);
  },
};
