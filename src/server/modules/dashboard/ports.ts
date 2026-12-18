import type { Tx } from "@/server/db/tx";
import type {
  AssignedAtRow,
  OutstandingTotalRow,
} from "@/server/modules/assignments/types";

/**
 * Read-model port for the LLD 07 assignment service.
 *
 * The shape is exactly LLD 07 §6 (`getAssignedAt`, `getOutstandingTotals`),
 * no wider: 07 owns the boundary rule and the event reconstruction. Route
 * handlers satisfy it with `getAssignmentService()` from
 * `@/server/modules/assignments/service`.
 */
export interface AssignmentService {
  getOutstandingTotals(
    tx: Tx,
    filter: { baseId?: string; equipmentTypeId?: string },
  ): OutstandingTotalRow[];
  getAssignedAt(
    tx: Tx,
    filter: { baseIds: string[]; equipmentTypeId?: string; at: string },
  ): AssignedAtRow[];
}
