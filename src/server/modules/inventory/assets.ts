import type { Clock } from "@/lib/clock";
import { ValidationError } from "@/lib/errors";
import { newId } from "@/lib/ids";
import type { Tx } from "@/server/db/tx";
import {
  AssetNotFoundError,
  InvalidAssetTransitionError,
  SerialNumberConflictError,
} from "./errors";
import { catalogReader } from "./ports";
import * as repo from "./repository";
import type { AssetSnapshot, AssetStatus, MovementKind } from "./types";

/**
 * Serialized asset registry and lifecycle guards (LLD 04 §5.3, §5.4).
 * Every transition is a guarded UPDATE with a row-count check; identity
 * columns are never updated.
 */

export function toAssetSnapshot(row: repo.AssetRow): AssetSnapshot {
  return {
    id: row.id,
    equipmentTypeId: row.equipmentTypeId,
    serialNumber: row.serialNumber,
    status: row.status,
    baseId: row.baseId,
    updatedAt: row.updatedAt,
  };
}

export function getAsset(tx: Tx, assetId: string): AssetSnapshot | null {
  const row = repo.getAssetRow(tx, assetId);
  return row ? toAssetSnapshot(row) : null;
}

export function requireAsset(
  tx: Tx,
  assetId: string,
  equipmentTypeId?: string,
): repo.AssetRow {
  const asset = repo.getAssetRow(tx, assetId);
  if (
    !asset ||
    (equipmentTypeId && asset.equipmentTypeId !== equipmentTypeId)
  ) {
    throw new AssetNotFoundError({ assetId, equipmentTypeId });
  }
  return asset;
}

/** Serialized assets are created only by purchases (LLD 05). */
export function registerAsset(
  tx: Tx,
  input: {
    equipmentTypeId: string;
    serialNumber: string;
    baseId: string;
    actorId: string;
  },
  clock: Clock,
): AssetSnapshot {
  const equipmentType = catalogReader.getEquipmentType(
    tx,
    input.equipmentTypeId,
  );
  if (!equipmentType.isActive) {
    throw new ValidationError("Equipment type is inactive.", {
      equipmentTypeId: input.equipmentTypeId,
    });
  }
  if (equipmentType.trackingMode !== "SERIALIZED") {
    throw new ValidationError(
      "Assets can only be registered for serialized equipment.",
      { equipmentTypeId: input.equipmentTypeId },
    );
  }
  const base = catalogReader.getBase(tx, input.baseId);
  if (!base.isActive) {
    throw new ValidationError("Base is inactive.", { baseId: input.baseId });
  }
  const serialNumber = input.serialNumber.trim();
  if (serialNumber.length < 1 || serialNumber.length > 64) {
    throw new ValidationError(
      "Serial number must be 1 to 64 characters after trimming.",
      { field: "serialNumber" },
    );
  }

  const now = clock.now().toISOString();
  const assetId = newId();
  try {
    repo.insertAsset(tx, {
      id: assetId,
      equipmentTypeId: input.equipmentTypeId,
      serialNumber,
      status: "IN_STOCK",
      baseId: input.baseId,
      createdAt: now,
      updatedAt: now,
    });
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (
      code === "SQLITE_CONSTRAINT_UNIQUE" ||
      code === "SQLITE_CONSTRAINT_PRIMARYKEY"
    ) {
      throw new SerialNumberConflictError({
        equipmentTypeId: input.equipmentTypeId,
        serialNumber,
      });
    }
    throw error;
  }

  const inserted = repo.getAssetRow(tx, assetId);
  if (!inserted) {
    throw new AssetNotFoundError({ assetId });
  }
  return toAssetSnapshot(inserted);
}

function transitionOrThrow(
  tx: Tx,
  input: {
    asset: repo.AssetRow;
    fromStatuses: readonly AssetStatus[];
    toStatus: AssetStatus;
    toBaseId: string | null;
    requireBaseId?: string | null;
    operation: string;
    now: string;
  },
): AssetStatus {
  const changes = repo.transitionAsset(tx, {
    assetId: input.asset.id,
    fromStatuses: input.fromStatuses,
    toStatus: input.toStatus,
    toBaseId: input.toBaseId,
    requireBaseId: input.requireBaseId,
    now: input.now,
  });
  if (changes !== 1) {
    throw new InvalidAssetTransitionError({
      assetId: input.asset.id,
      fromStatus: input.asset.status,
      operation: input.operation,
    });
  }
  return input.toStatus;
}

/**
 * Applies the asset side of one signed movement (LLD 04 §5.4) and returns the
 * resulting status. The movement row and balance update happen in the same
 * caller transaction, so a failed guard rolls everything back.
 */
export function applyMovementAssetTransition(
  tx: Tx,
  input: {
    assetId: string;
    equipmentTypeId: string;
    baseId: string;
    kind: MovementKind;
    quantityDelta: number;
    fromAssignedQty: number;
    now: string;
  },
): AssetStatus {
  const asset = requireAsset(tx, input.assetId, input.equipmentTypeId);
  const operation = input.kind;

  switch (input.kind) {
    case "PURCHASE": {
      // Serialized purchases register the asset first (IN_STOCK at base).
      if (asset.status !== "IN_STOCK" || asset.baseId !== input.baseId) {
        throw new InvalidAssetTransitionError({
          assetId: asset.id,
          fromStatus: asset.status,
          operation,
        });
      }
      return "IN_STOCK";
    }
    case "TRANSFER_OUT":
      return transitionOrThrow(tx, {
        asset,
        fromStatuses: ["IN_STOCK"],
        toStatus: "IN_TRANSIT",
        toBaseId: null,
        requireBaseId: input.baseId,
        operation,
        now: input.now,
      });
    case "TRANSFER_IN":
      return transitionOrThrow(tx, {
        asset,
        fromStatuses: ["IN_TRANSIT"],
        toStatus: "IN_STOCK",
        toBaseId: input.baseId,
        requireBaseId: null,
        operation,
        now: input.now,
      });
    case "EXPENDITURE": {
      const fromStatus: AssetStatus =
        input.fromAssignedQty === 1 ? "ASSIGNED" : "IN_STOCK";
      if ((asset.status === "ASSIGNED") !== (input.fromAssignedQty === 1)) {
        throw new InvalidAssetTransitionError({
          assetId: asset.id,
          fromStatus: asset.status,
          operation,
        });
      }
      return transitionOrThrow(tx, {
        asset,
        fromStatuses: [fromStatus],
        toStatus: "EXPENDED",
        toBaseId: asset.baseId,
        requireBaseId: input.baseId,
        operation,
        now: input.now,
      });
    }
    case "ADJUSTMENT":
      return transitionOrThrow(tx, {
        asset,
        fromStatuses: ["IN_STOCK"],
        toStatus: "RETIRED",
        toBaseId: asset.baseId,
        requireBaseId: input.baseId,
        operation,
        now: input.now,
      });
  }
}

export function allocateAssets(
  tx: Tx,
  input: {
    assetIds: readonly string[];
    baseId: string;
    equipmentTypeId: string;
    now: string;
  },
): void {
  for (const assetId of input.assetIds) {
    const asset = requireAsset(tx, assetId, input.equipmentTypeId);
    transitionOrThrow(tx, {
      asset,
      fromStatuses: ["IN_STOCK"],
      toStatus: "ASSIGNED",
      toBaseId: input.baseId,
      requireBaseId: input.baseId,
      operation: "ALLOCATE",
      now: input.now,
    });
  }
}

export function releaseAssets(
  tx: Tx,
  input: {
    assetIds: readonly string[];
    baseId: string;
    equipmentTypeId: string;
    now: string;
  },
): void {
  for (const assetId of input.assetIds) {
    const asset = requireAsset(tx, assetId, input.equipmentTypeId);
    transitionOrThrow(tx, {
      asset,
      fromStatuses: ["ASSIGNED"],
      toStatus: "IN_STOCK",
      toBaseId: input.baseId,
      requireBaseId: input.baseId,
      operation: "RELEASE",
      now: input.now,
    });
  }
}
