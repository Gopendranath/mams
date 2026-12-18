import { eq, inArray } from "drizzle-orm";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { bases, equipmentTypes } from "@/server/db/schema";
import type { EquipmentCategory } from "@/server/db/schema";
import type { Tx } from "@/server/db/tx";
import type { TrackingMode } from "@/server/modules/inventory/types";

/**
 * TODO(merge): replace with LLD 03 module.
 *
 * Local read-only port for the not-yet-merged bases and equipment catalog.
 * The interface mirrors LLD 03 §6.2 (`CatalogReader`) restricted to what the
 * purchases module consumes; the adapter reads the merged tables and never
 * writes them. When LLD 03 lands, delete this file and import its reader.
 */

export interface EquipmentTypeRow {
  id: string;
  name: string;
  category: EquipmentCategory;
  trackingMode: TrackingMode;
  unitOfMeasure: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export type ActiveBase = { id: string; code: string; name: string };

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
    if (ids.length === 0) return new Map();
    const unique = [...new Set(ids)];
    const rows = tx
      .select()
      .from(equipmentTypes)
      .where(inArray(equipmentTypes.id, unique))
      .all();
    return new Map(rows.map((row) => [row.id, row]));
  },

  requireActiveBase(tx, id) {
    const row = tx.select().from(bases).where(eq(bases.id, id)).get();
    if (!row) throw new NotFoundError("Base not found.");
    if (!row.isActive) {
      throw new ValidationError("Base is inactive.", {
        entity: "base",
        id,
        isActive: false,
      });
    }
    return { id: row.id, code: row.code, name: row.name };
  },
};
