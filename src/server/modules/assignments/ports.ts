import type { Tx } from "@/server/db/tx";
import { getCatalogReader } from "@/server/modules/catalog";
import type { TrackingMode } from "@/server/modules/inventory/types";

/**
 * Ports that narrow merged modules to the smallest shape LLD 07 consumes.
 * Each block names the owning module; none reimplements it.
 */

// ---------------------------------------------------------------------------
// LLD 03 (bases and equipment catalog): adapter over CatalogReader §6.2.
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

/** Read-only adapter over LLD 03's CatalogReader. Never writes. */
export const catalogPort: CatalogPort = {
  requireActiveBase(tx, baseId) {
    getCatalogReader().requireActiveBase(tx, baseId);
  },
  requireEquipmentType(tx, equipmentTypeId) {
    const row = getCatalogReader().requireActiveEquipmentType(
      tx,
      equipmentTypeId,
    );
    return { id: row.id, trackingMode: row.trackingMode };
  },
};
