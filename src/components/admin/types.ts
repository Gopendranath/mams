import type { Role } from "@/lib/roles";

/** Minimal base projection shared with client components. */
export type BaseOption = {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
};

export type EquipmentCategoryValue =
  "VEHICLE" | "WEAPON" | "AMMUNITION" | "OTHER";

export type TrackingModeValue = "QUANTITY" | "SERIALIZED";

/** View shapes mirror the API DTOs without importing server modules. */
export type UserView = {
  id: string;
  name: string;
  email: string;
  role: Role;
  isActive: boolean;
  baseIds: string[];
  createdAt: string;
  updatedAt: string;
};

export type BaseView = {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};

export type EquipmentView = {
  id: string;
  name: string;
  category: EquipmentCategoryValue;
  trackingMode: TrackingModeValue;
  unitOfMeasure: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};

export type AuditEntryView = {
  id: string;
  actorId: string | null;
  actorName: string;
  action: string;
  entityType: string;
  entityId: string;
  baseId: string | null;
  before: unknown;
  after: unknown;
  correlationId: string;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
};

export type FieldErrors = Record<string, string>;
