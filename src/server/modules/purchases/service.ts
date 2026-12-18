import type { Paged } from "@/lib/pagination";
import {
  ConflictError,
  InternalError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors";
import { newId } from "@/lib/ids";
import { createLogger } from "@/lib/logger";
import type { AuthContext } from "@/server/authorization/types";
import { assertEntityScope } from "@/server/authorization/guards";
import { baseScopeFilter } from "@/server/authorization/scope";
import type { Tx } from "@/server/db/tx";
import { buildAuditEvent } from "@/server/modules/audit/audit.service";
import { toClientOperationId } from "@/server/modules/platform/idempotency/service";
import type { EquipmentTypeRow } from "./catalog";
import * as repo from "./repository";
import type {
  CreatePurchaseInput,
  ListPurchasesQuery,
  PurchaseDetailDto,
  PurchaseItemDto,
  PurchaseLineInput,
  PurchaseRequestMeta,
  PurchaseService,
  PurchaseServiceDeps,
  PurchaseSummaryDto,
} from "./types";

/**
 * Purchase posting and history (LLD 05 §8.1). Runs inside the caller's
 * `BEGIN IMMEDIATE` transaction; stock effects go through the inventory
 * service and the audit row through the audit service, never their tables.
 */

function parseAssetIds(assetIdsJson: string | null): string[] {
  if (assetIdsJson === null) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(assetIdsJson);
  } catch {
    throw new InternalError("Purchase item asset reference is corrupt.");
  }
  if (
    !Array.isArray(parsed) ||
    parsed.some((value) => typeof value !== "string")
  ) {
    throw new InternalError("Purchase item asset reference is corrupt.");
  }
  return parsed as string[];
}

function assertLineAgainstCatalog(
  line: PurchaseLineInput,
  equipmentType: EquipmentTypeRow | undefined,
  index: number,
): void {
  const path = `items.${index}`;
  if (
    (line.quantity === undefined) ===
    (line.assetSerialNumbers === undefined)
  ) {
    throw new ValidationError(
      "Exactly one of quantity or assetSerialNumbers is required.",
      { [path]: "exactly_one_required" },
    );
  }
  if (!equipmentType) {
    throw new ValidationError("Equipment type not found.", {
      [`${path}.equipmentTypeId`]: "unknown",
    });
  }
  if (!equipmentType.isActive) {
    throw new ValidationError("Equipment type is inactive.", {
      [`${path}.equipmentTypeId`]: "inactive",
    });
  }
  if (equipmentType.trackingMode === "QUANTITY" && line.assetSerialNumbers) {
    throw new ValidationError(
      "Quantity is required for quantity-tracked equipment.",
      { [path]: "quantity_required" },
    );
  }
  if (
    equipmentType.trackingMode === "SERIALIZED" &&
    line.quantity !== undefined
  ) {
    throw new ValidationError(
      "Serial numbers are required for serialized equipment.",
      { [path]: "serial_numbers_required" },
    );
  }
}

export function createPurchaseService(
  deps: PurchaseServiceDeps,
): PurchaseService {
  const { clock, inventory, audit, catalog } = deps;

  function create(
    tx: Tx,
    input: CreatePurchaseInput,
    auth: AuthContext,
    idempotencyKey: string,
    meta: PurchaseRequestMeta,
  ): PurchaseDetailDto {
    const startedAt = performance.now();
    const logger = createLogger({ requestId: meta.requestId });

    // 1. Base is the scope anchor: out-of-scope is indistinguishable from
    //    missing (404); an in-scope inactive base is a payload error (400).
    assertEntityScope(auth, input.baseId);
    const base = catalog.requireActiveBase(tx, input.baseId);

    // 2. Catalog: every type exists, is active and matches the line shape.
    const types = catalog.getEquipmentTypes(
      tx,
      input.items.map((line) => line.equipmentTypeId),
    );
    input.items.forEach((line, index) => {
      assertLineAgainstCatalog(line, types.get(line.equipmentTypeId), index);
    });

    // 3. Backstop when the idempotency row has expired (LLD 05 §8.2).
    const operationId = toClientOperationId(auth.user.id, idempotencyKey);
    if (repo.findByOperation(tx, operationId)) {
      throw new ConflictError("Client operation ID already used.", {
        clientOperationId: operationId,
      });
    }

    // 4. Header.
    const purchaseId = newId();
    const recordedAt = clock.now().toISOString();
    repo.insertHeader(tx, {
      id: purchaseId,
      baseId: input.baseId,
      purchaseDate: input.purchaseDate,
      reference: input.reference ?? null,
      status: "RECORDED",
      clientOperationId: operationId,
      recordedBy: auth.user.id,
      recordedAt,
    });

    // 5. Lines: the item ID is generated first so every inventory call
    //    names its source line.
    const items: PurchaseItemDto[] = [];
    for (const [index, line] of input.items.entries()) {
      const equipmentType = types.get(line.equipmentTypeId);
      if (!equipmentType) {
        throw new InternalError("Equipment type disappeared mid-posting.");
      }
      const itemId = newId();
      const assetIds: string[] = [];
      const assets: { id: string; serialNumber: string }[] = [];

      if (line.assetSerialNumbers) {
        for (const serialNumber of line.assetSerialNumbers) {
          const asset = inventory.registerAsset(tx, {
            equipmentTypeId: line.equipmentTypeId,
            serialNumber,
            baseId: input.baseId,
            actorId: auth.user.id,
          });
          assetIds.push(asset.id);
          assets.push({ id: asset.id, serialNumber: asset.serialNumber });
          inventory.postMovement(tx, {
            baseId: input.baseId,
            equipmentTypeId: line.equipmentTypeId,
            quantityDelta: 1,
            kind: "PURCHASE",
            sourceType: "PURCHASE",
            sourceId: purchaseId,
            sourceLineId: itemId,
            actorId: auth.user.id,
            occurredAt: input.purchaseDate,
            assetId: asset.id,
          });
        }
      } else {
        const quantity = line.quantity;
        if (quantity === undefined) {
          throw new ValidationError("Quantity is required.", {
            [`items.${index}`]: "quantity_required",
          });
        }
        inventory.postMovement(tx, {
          baseId: input.baseId,
          equipmentTypeId: line.equipmentTypeId,
          quantityDelta: quantity,
          kind: "PURCHASE",
          sourceType: "PURCHASE",
          sourceId: purchaseId,
          sourceLineId: itemId,
          actorId: auth.user.id,
          occurredAt: input.purchaseDate,
        });
      }

      const quantity = line.quantity ?? assetIds.length;
      repo.insertItem(tx, {
        id: itemId,
        purchaseId,
        lineNo: index + 1,
        equipmentTypeId: line.equipmentTypeId,
        trackingMode: equipmentType.trackingMode,
        quantity,
        assetIdsJson: assetIds.length > 0 ? JSON.stringify(assetIds) : null,
      });
      items.push({
        id: itemId,
        lineNo: index + 1,
        equipmentTypeId: line.equipmentTypeId,
        equipmentTypeName: equipmentType.name,
        trackingMode: equipmentType.trackingMode,
        quantity,
        ...(equipmentType.trackingMode === "SERIALIZED" ? { assets } : {}),
      });
    }

    const body: PurchaseDetailDto = {
      id: purchaseId,
      baseId: base.id,
      base: { id: base.id, code: base.code, name: base.name },
      purchaseDate: input.purchaseDate,
      reference: input.reference ?? null,
      status: "RECORDED",
      recordedBy: { id: auth.user.id, displayName: auth.user.name },
      recordedAt,
      items,
    };

    // 6. Audit row in the same transaction (LLD 09).
    audit.record(
      tx,
      buildAuditEvent(
        {
          actorId: auth.user.id,
          correlationId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
        {
          action: "PURCHASE_CREATED",
          entityType: "PURCHASE",
          entityId: purchaseId,
          baseId: input.baseId,
          before: null,
          after: {
            purchaseDate: input.purchaseDate,
            reference: input.reference ?? null,
            items: items.map((item) => ({
              equipmentTypeId: item.equipmentTypeId,
              trackingMode: item.trackingMode,
              quantity: item.quantity,
              assetIds: item.assets?.map((asset) => asset.id) ?? [],
            })),
          },
        },
      ),
    );

    const totalQuantity = items.reduce((sum, item) => sum + item.quantity, 0);
    logger(
      "info",
      {
        actorId: auth.user.id,
        baseId: input.baseId,
        purchaseId,
        lineCount: items.length,
        serializedLineCount: items.filter(
          (item) => item.trackingMode === "SERIALIZED",
        ).length,
        totalQuantity,
        outcome: "created",
        durationMs: Math.round(performance.now() - startedAt),
      },
      "purchases.created",
    );

    return body;
  }

  function list(
    tx: Tx,
    query: ListPurchasesQuery,
    auth: AuthContext,
  ): Paged<PurchaseSummaryDto> {
    const scope = baseScopeFilter(auth);
    const { rows, total } = repo.list(tx, {
      ...query,
      baseIds: scope.kind === "all" ? "ALL" : scope.baseIds,
    });
    return {
      items: rows,
      meta: { page: query.page, pageSize: query.pageSize, total },
    };
  }

  function getById(tx: Tx, id: string, auth: AuthContext): PurchaseDetailDto {
    const row = repo.findById(tx, id);
    if (!row) throw new NotFoundError();
    // Defense in depth: a route-level mistake cannot leak another base.
    assertEntityScope(auth, row.header.baseId);

    const items: PurchaseItemDto[] = row.items.map((item) => {
      const assetIds = parseAssetIds(item.assetIdsJson);
      const assets = assetIds.map((assetId) => {
        const asset = inventory.getAsset(tx, assetId);
        if (!asset) {
          throw new InternalError("Purchase asset reference is missing.");
        }
        return { id: asset.id, serialNumber: asset.serialNumber };
      });
      return {
        id: item.id,
        lineNo: item.lineNo,
        equipmentTypeId: item.equipmentTypeId,
        equipmentTypeName: item.equipmentTypeName,
        trackingMode: item.trackingMode,
        quantity: item.quantity,
        ...(item.trackingMode === "SERIALIZED" ? { assets } : {}),
      };
    });

    return {
      id: row.header.id,
      baseId: row.header.baseId,
      base: {
        id: row.header.baseId,
        code: row.header.baseCode,
        name: row.header.baseName,
      },
      purchaseDate: row.header.purchaseDate,
      reference: row.header.reference,
      status: row.header.status,
      recordedBy: {
        id: row.header.recordedBy,
        displayName: row.header.recordedByName,
      },
      recordedAt: row.header.recordedAt,
      items,
    };
  }

  return { create, list, getById };
}
