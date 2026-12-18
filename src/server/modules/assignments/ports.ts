import { eq } from "drizzle-orm";
import { NotFoundError, ValidationError } from "@/lib/errors";
import type { Tx } from "@/server/db/tx";
import { bases, equipmentTypes } from "@/server/db/schema";
import type { TrackingMode } from "@/server/modules/inventory/types";

/**
 * Local ports for dependencies that are not merged into this worktree yet.
 * Each block is the smallest shape LLD 07 consumes and is marked with the
 * module that will replace it. Do not grow these into full implementations.
 */

// ---------------------------------------------------------------------------
// TODO(merge): replace with LLD 03 bases and equipment catalog module.
// ---------------------------------------------------------------------------

export interface EquipmentTypeView {
  id: string;
  trackingMode: TrackingMode;
}

export interface CatalogPort {
  /** Missing base is `404`; an existing inactive base is `400` (LLD 07 §10). */
  requireActiveBase(tx: Tx, baseId: string): void;
  /** Missing type is `404`; an existing inactive type is `400`. */
  requireEquipmentType(tx: Tx, equipmentTypeId: string): EquipmentTypeView;
}

/** Read-only adapter over the merged catalog tables. Never writes them. */
export const catalogPort: CatalogPort = {
  requireActiveBase(tx, baseId) {
    const row = tx
      .select({ id: bases.id, isActive: bases.isActive })
      .from(bases)
      .where(eq(bases.id, baseId))
      .get();
    if (!row) {
      throw new NotFoundError("Base not found.", { baseId });
    }
    if (!row.isActive) {
      throw new ValidationError("Base is inactive.", { baseId });
    }
  },
  requireEquipmentType(tx, equipmentTypeId) {
    const row = tx
      .select({
        id: equipmentTypes.id,
        trackingMode: equipmentTypes.trackingMode,
        isActive: equipmentTypes.isActive,
      })
      .from(equipmentTypes)
      .where(eq(equipmentTypes.id, equipmentTypeId))
      .get();
    if (!row) {
      throw new NotFoundError("Equipment type not found.", {
        equipmentTypeId,
      });
    }
    if (!row.isActive) {
      throw new ValidationError("Equipment type is inactive.", {
        equipmentTypeId,
      });
    }
    return { id: row.id, trackingMode: row.trackingMode };
  },
};
