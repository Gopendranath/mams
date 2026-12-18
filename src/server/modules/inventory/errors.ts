import {
  ConflictError,
  InvalidTransitionError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors";

/**
 * Domain errors of the inventory module (LLD 04 §10). Each extends the
 * platform taxonomy so the API boundary maps it to the canonical envelope.
 */

export class DuplicateMovementError extends ConflictError {
  constructor(details: {
    sourceType: string;
    sourceId: string;
    sourceLineId: string;
  }) {
    super("This movement was already posted.", details);
  }
}

export class SerialNumberConflictError extends ConflictError {
  constructor(details: { equipmentTypeId: string; serialNumber: string }) {
    super("An asset with this serial number already exists.", details);
  }
}

export class AssetNotFoundError extends NotFoundError {
  constructor(details: { assetId: string; equipmentTypeId?: string }) {
    super("Asset not found.", details);
  }
}

export class InvalidAssetTransitionError extends InvalidTransitionError {
  constructor(details: {
    assetId: string;
    fromStatus: string;
    operation: string;
  }) {
    super("The asset is not in a state that allows this action.", details);
  }
}

export class InvalidAdjustmentError extends ValidationError {
  constructor(message: string, details?: Record<string, unknown>) {
    super(message, details);
  }
}
