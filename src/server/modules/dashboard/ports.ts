import type { Tx } from "@/server/db/tx";

/**
 * Local port for the assignment read models LLD 08 consumes.
 *
 * TODO(merge): replace with the LLD 07 assignments and expenditures module.
 * The shapes are exactly LLD 07 §6 (`getAssignedAt`, `getOutstandingTotals`),
 * no wider: 07 owns the boundary rule and the event reconstruction.
 */
export interface AssignmentService {
  getOutstandingTotals(
    tx: Tx,
    filter: { baseId?: string; equipmentTypeId?: string },
  ): Array<{ baseId: string; equipmentTypeId: string; outstandingQty: number }>;
  getAssignedAt(
    tx: Tx,
    filter: { baseIds: string[]; equipmentTypeId?: string; at: string },
  ): Array<{ baseId: string; equipmentTypeId: string; assignedQty: number }>;
}

/**
 * TODO(merge): remove once LLD 07 exists. Until then the dashboard reports
 * zero assigned stock rather than reading 07's tables directly.
 */
export function createPendingAssignmentService(): AssignmentService {
  return {
    getOutstandingTotals: () => [],
    getAssignedAt: () => [],
  };
}
