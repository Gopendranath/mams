import { eq, inArray } from "drizzle-orm";
import { NotFoundError, ValidationError } from "@/lib/errors";
import type { Tx } from "@/server/db/tx";
import { bases, equipmentTypes, user } from "@/server/db/schema";

/**
 * Local ports for dependencies that are not merged into this worktree yet.
 * Each block is the smallest shape the Transfers module consumes and is
 * marked with the module that will replace it. Do not grow these into full
 * implementations.
 */

// ---------------------------------------------------------------------------
// TODO(merge): replace with LLD 03 bases and equipment catalog module
// (`CatalogReader`, LLD 03 §6.2).
// ---------------------------------------------------------------------------

export type BaseRow = typeof bases.$inferSelect;
export type EquipmentTypeRow = typeof equipmentTypes.$inferSelect;
export type ActiveBase = Pick<BaseRow, "id" | "code" | "name">;
export type ActiveEquipmentType = Pick<
  EquipmentTypeRow,
  "id" | "name" | "category" | "trackingMode" | "unitOfMeasure"
>;

/**
 * Minimal CatalogReader matching LLD 03 §6. `getBase` mirrors
 * `BaseService.getById` (§6.1) and returns inactive rows too, so historical
 * transfers still render their base reference.
 */
export interface CatalogReader {
  getBase(tx: Tx, baseId: string): BaseRow | null;
  getEquipmentType(tx: Tx, equipmentTypeId: string): EquipmentTypeRow | null;
  getEquipmentTypes(
    tx: Tx,
    equipmentTypeIds: readonly string[],
  ): Map<string, EquipmentTypeRow>;
  /** Throws NotFoundError, or ValidationError when the base is inactive. */
  requireActiveBase(tx: Tx, baseId: string): ActiveBase;
  /** Throws NotFoundError, or ValidationError when the type is inactive. */
  requireActiveEquipmentType(
    tx: Tx,
    equipmentTypeId: string,
  ): ActiveEquipmentType;
}

/** Read-only adapter over the merged catalog tables. Never writes them. */
export const catalogReader: CatalogReader = {
  getBase(tx, baseId) {
    return tx.select().from(bases).where(eq(bases.id, baseId)).get() ?? null;
  },
  getEquipmentType(tx, equipmentTypeId) {
    return (
      tx
        .select()
        .from(equipmentTypes)
        .where(eq(equipmentTypes.id, equipmentTypeId))
        .get() ?? null
    );
  },
  getEquipmentTypes(tx, equipmentTypeIds) {
    if (equipmentTypeIds.length === 0) return new Map();
    const rows = tx
      .select()
      .from(equipmentTypes)
      .where(inArray(equipmentTypes.id, [...equipmentTypeIds]))
      .all();
    return new Map(rows.map((row) => [row.id, row]));
  },
  requireActiveBase(tx, baseId) {
    const row = catalogReader.getBase(tx, baseId);
    if (!row) {
      throw new NotFoundError("Base not found.", { baseId });
    }
    if (!row.isActive) {
      throw new ValidationError("Base is inactive.", {
        entity: "BASE",
        id: baseId,
        isActive: false,
      });
    }
    return { id: row.id, code: row.code, name: row.name };
  },
  requireActiveEquipmentType(tx, equipmentTypeId) {
    const row = catalogReader.getEquipmentType(tx, equipmentTypeId);
    if (!row) {
      throw new NotFoundError("Equipment type not found.", {
        equipmentTypeId,
      });
    }
    if (!row.isActive) {
      throw new ValidationError("Equipment type is inactive.", {
        entity: "EQUIPMENT_TYPE",
        id: equipmentTypeId,
        isActive: false,
      });
    }
    return {
      id: row.id,
      name: row.name,
      category: row.category,
      trackingMode: row.trackingMode,
      unitOfMeasure: row.unitOfMeasure,
    };
  },
};

// ---------------------------------------------------------------------------
// TODO(merge): replace with LLD 02 user directory for actor display names.
// ---------------------------------------------------------------------------

export interface UserDirectory {
  getDisplayNames(tx: Tx, userIds: readonly string[]): Map<string, string>;
}

export const userDirectory: UserDirectory = {
  getDisplayNames(tx, userIds) {
    const ids = [...new Set(userIds)];
    if (ids.length === 0) return new Map();
    const rows = tx
      .select({ id: user.id, name: user.name })
      .from(user)
      .where(inArray(user.id, ids))
      .all();
    return new Map(rows.map((row) => [row.id, row.name]));
  },
};
