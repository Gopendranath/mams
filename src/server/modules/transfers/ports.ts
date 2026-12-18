import { inArray } from "drizzle-orm";
import type { Tx } from "@/server/db/tx";
import { user } from "@/server/db/schema";
import { getCatalogReader } from "@/server/modules/catalog";
import type { ActiveBase, BaseRow } from "@/server/modules/bases/types";
import type {
  ActiveEquipmentType,
  EquipmentTypeRow,
} from "@/server/modules/equipment-catalog/types";

/**
 * Ports for the Transfers module (LLD 06). The catalog is LLD 03's merged
 * reader; the user directory stays a local read-only adapter because LLD 02
 * exports no display-name directory.
 */

// ---------------------------------------------------------------------------
// LLD 03 (bases and equipment catalog): CatalogReader §6.2.
// ---------------------------------------------------------------------------

export type { ActiveBase, ActiveEquipmentType, BaseRow, EquipmentTypeRow };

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

export const catalogReader: CatalogReader = getCatalogReader();

// ---------------------------------------------------------------------------
// User display names: local read-only adapter over Better Auth's `user` table.
// LLD 02 owns that table but exports no user directory, so this adapter reads
// only `id` and `name` for actor labels. It never writes.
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
