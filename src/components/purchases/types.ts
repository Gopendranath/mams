/**
 * Shared purchase UI vocabulary. Deliberately free of server imports so both
 * server pages and client islands can use it.
 */

export type TrackingMode = "QUANTITY" | "SERIALIZED";

export interface BaseOption {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
}

export interface EquipmentOption {
  id: string;
  name: string;
  trackingMode: TrackingMode;
  unitOfMeasure: string;
  category: string;
  isActive: boolean;
}

export interface LineDraft {
  /** Stable client key: the line's identity while it is edited or removed. */
  key: string;
  equipmentTypeId: string;
  quantity: string;
  serials: string;
}

export interface PurchaseDraft {
  baseId: string;
  purchaseDate: string;
  reference: string;
  lines: LineDraft[];
}

/**
 * Control id -> human-readable issue. Keys are DOM ids so the error summary
 * can link each message to the field that owns it.
 */
export type IssueMap = Record<string, string>;
