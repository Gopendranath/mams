export type TransferStatus =
  "DRAFT" | "DISPATCHED" | "RECEIVED" | "CANCELLED" | "REVERSED";

export type AssignmentStatus = "OPEN" | "PARTIALLY_RETURNED" | "RETURNED";

export type AssetStatus =
  "IN_STOCK" | "IN_TRANSIT" | "ASSIGNED" | "EXPENDED" | "RETIRED";
