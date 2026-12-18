import type { Paged } from "@/lib/pagination";
import type { AuthContext } from "@/server/authorization/types";
import type { Tx } from "@/server/db/tx";
import type {
  EquipmentCategory,
  EquipmentTypeRow as EquipmentTypeSchemaRow,
  TrackingMode,
} from "@/server/db/schema";

/** One `equipment_types` row as stored (LLD 03 §6.1). */
export type EquipmentTypeRow = EquipmentTypeSchemaRow;

/** Active projection handed to transactional modules. */
export type ActiveEquipmentType = Pick<
  EquipmentTypeRow,
  "id" | "name" | "category" | "trackingMode" | "unitOfMeasure"
>;

/** API JSON shape (camelCase, LLD 03 §4.3). */
export interface EquipmentTypeDto {
  id: string;
  name: string;
  category: EquipmentCategory;
  trackingMode: TrackingMode;
  unitOfMeasure: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Validated `GET /api/v1/equipment-types` query. */
export interface EquipmentTypeListQuery {
  page: number;
  pageSize: number;
  q?: string;
  isActive?: boolean;
  category?: EquipmentCategory;
  trackingMode?: TrackingMode;
  sortBy: "name" | "category" | "createdAt";
  sortDir: "asc" | "desc";
}

/**
 * Service seam of LLD 03 §6.1. The catalog is global, so `list` takes no
 * request context; the route still enforces `equipment:read`.
 */
export interface EquipmentTypeService {
  create(ctx: AuthContext, input: unknown): EquipmentTypeDto;
  update(ctx: AuthContext, id: string, input: unknown): EquipmentTypeDto;
  list(query: unknown): Paged<EquipmentTypeDto>;
  getById(tx: Tx, id: string): EquipmentTypeRow | null;
  getMany(tx: Tx, ids: readonly string[]): Map<string, EquipmentTypeRow>;
  requireActiveEquipmentType(tx: Tx, id: string): ActiveEquipmentType;
}
