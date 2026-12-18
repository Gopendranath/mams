import { type Clock, systemClock } from "@/lib/clock";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { newId } from "@/lib/ids";
import { createLogger } from "@/lib/logger";
import { pageMeta } from "@/lib/pagination";
import { requirePermission } from "@/server/authorization/guards";
import type { AuthContext } from "@/server/authorization/types";
import { withReadTransaction, withTransaction } from "@/server/db/tx";
import { buildAuditEvent } from "@/server/modules/audit/audit.service";
import type { AuditService } from "@/server/modules/audit/audit.service";
import type { AuditContext } from "@/server/modules/audit/audit.types";
import * as repo from "./repository";
import {
  equipmentTypeCreateSchema,
  equipmentTypeListQuerySchema,
  equipmentTypeUpdateSchema,
} from "./schema";
import type {
  ActiveEquipmentType,
  EquipmentTypeDto,
  EquipmentTypeRow,
  EquipmentTypeService,
} from "./types";

export interface EquipmentTypeServiceDeps {
  audit: AuditService;
  clock?: Clock;
}

function toDto(row: EquipmentTypeRow): EquipmentTypeDto {
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    trackingMode: row.trackingMode,
    unitOfMeasure: row.unitOfMeasure,
    isActive: row.isActive,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** Bounded audit snapshot, never the full ORM row (LLD 03 §11). */
function auditSnapshot(row: EquipmentTypeRow): {
  id: string;
  name: string;
  category: string;
  trackingMode: string;
  unitOfMeasure: string;
  isActive: boolean;
} {
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    trackingMode: row.trackingMode,
    unitOfMeasure: row.unitOfMeasure,
    isActive: row.isActive,
  };
}

function auditContext(ctx: AuthContext): AuditContext {
  return {
    actorId: ctx.user.id,
    correlationId: ctx.requestId,
    ipAddress: ctx.ipAddress ?? null,
    userAgent: ctx.userAgent ?? null,
  };
}

function nameConflict(): ConflictError {
  return new ConflictError("An equipment type with this name already exists.", {
    field: "name",
  });
}

/** The NOCASE UNIQUE index is the final arbiter after the pre-check. */
function isUniqueNameViolation(error: unknown): boolean {
  const seen = new Set<unknown>();
  let current: unknown = error;
  while (
    current !== null &&
    typeof current === "object" &&
    !seen.has(current)
  ) {
    seen.add(current);
    const { code, message } = current as { code?: unknown; message?: unknown };
    if (
      typeof code === "string" &&
      code.startsWith("SQLITE_CONSTRAINT") &&
      typeof message === "string" &&
      message.includes("equipment_types.name")
    ) {
      return true;
    }
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

/**
 * Equipment catalog (LLD 03). It is global master data: no base scope, but
 * every command re-asserts `equipment:manage` and audits inside its one
 * transaction.
 */
export function createEquipmentTypeService(
  deps: EquipmentTypeServiceDeps,
): EquipmentTypeService {
  const clock = deps.clock ?? systemClock;
  const audit = deps.audit;
  const logger = createLogger();

  function record(
    tx: Parameters<AuditService["record"]>[0],
    ctx: AuthContext,
    fields: Parameters<typeof buildAuditEvent>[1],
  ): void {
    audit.record(tx, buildAuditEvent(auditContext(ctx), fields));
  }

  return {
    create(ctx, input) {
      requirePermission(ctx, "equipment:manage");
      const data = equipmentTypeCreateSchema.parse(input);
      const startedAt = performance.now();

      const created = withTransaction((tx) => {
        if (repo.findByName(tx, data.name)) throw nameConflict();

        const now = clock.now().toISOString();
        const row: EquipmentTypeRow = {
          id: newId(),
          name: data.name,
          category: data.category,
          trackingMode: data.trackingMode,
          unitOfMeasure: data.unitOfMeasure,
          isActive: true,
          createdAt: now,
          updatedAt: now,
        };
        try {
          repo.insert(tx, row);
        } catch (error) {
          if (isUniqueNameViolation(error)) throw nameConflict();
          throw error;
        }

        record(tx, ctx, {
          action: "EQUIPMENT_TYPE_CREATED",
          entityType: "EQUIPMENT_TYPE",
          entityId: row.id,
          baseId: null,
          before: null,
          after: auditSnapshot(row),
        });
        return row;
      });

      logger(
        "info",
        {
          event: "master_data.created",
          requestId: ctx.requestId,
          actorId: ctx.user.id,
          entity: "equipment_type",
          entityId: created.id,
          changedFields: ["name", "category", "trackingMode", "unitOfMeasure"],
          durationMs: Math.round(performance.now() - startedAt),
        },
        "master_data.created",
      );
      return toDto(created);
    },

    update(ctx, id, input) {
      requirePermission(ctx, "equipment:manage");
      const data = equipmentTypeUpdateSchema.parse(input);
      const startedAt = performance.now();

      const { updated, changedFields } = withTransaction((tx) => {
        const before = repo.findById(tx, id);
        if (!before) throw new NotFoundError("Equipment type not found.");

        if (data.name !== undefined) {
          const duplicate = repo.findByName(tx, data.name);
          if (duplicate && duplicate.id !== id) throw nameConflict();
        }

        const after: EquipmentTypeRow = {
          ...before,
          ...(data.name !== undefined ? { name: data.name } : {}),
          ...(data.category !== undefined ? { category: data.category } : {}),
          ...(data.unitOfMeasure !== undefined
            ? { unitOfMeasure: data.unitOfMeasure }
            : {}),
          ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
          updatedAt: clock.now().toISOString(),
        };
        const changed = repo.update(tx, id, {
          name: after.name,
          category: after.category,
          unitOfMeasure: after.unitOfMeasure,
          isActive: after.isActive,
          updatedAt: after.updatedAt,
        });
        if (changed === 0) {
          throw new NotFoundError("Equipment type not found.");
        }

        record(tx, ctx, {
          action: "EQUIPMENT_TYPE_UPDATED",
          entityType: "EQUIPMENT_TYPE",
          entityId: id,
          baseId: null,
          before: auditSnapshot(before),
          after: auditSnapshot(after),
        });

        const changedFields: string[] = [];
        if (after.name !== before.name) changedFields.push("name");
        if (after.category !== before.category) changedFields.push("category");
        if (after.unitOfMeasure !== before.unitOfMeasure) {
          changedFields.push("unitOfMeasure");
        }
        if (after.isActive !== before.isActive) changedFields.push("isActive");
        return { updated: after, changedFields };
      });

      logger(
        "info",
        {
          event: "master_data.updated",
          requestId: ctx.requestId,
          actorId: ctx.user.id,
          entity: "equipment_type",
          entityId: updated.id,
          changedFields,
          durationMs: Math.round(performance.now() - startedAt),
        },
        "master_data.updated",
      );
      return toDto(updated);
    },

    list(query) {
      // The schema accepts both raw query strings and normalized booleans,
      // so it is safe to validate again at the service boundary.
      const parsed = equipmentTypeListQuerySchema.parse(query);
      const filter = {
        isActive: parsed.isActive,
        q: parsed.q,
        category: parsed.category,
        trackingMode: parsed.trackingMode,
      };

      const { rows, total } = withReadTransaction((tx) => {
        const total = repo.countRows(tx, filter);
        const rows = repo.list(
          tx,
          filter,
          { column: parsed.sortBy, direction: parsed.sortDir },
          parsed.pageSize,
          (parsed.page - 1) * parsed.pageSize,
        );
        return { rows, total };
      });

      return { items: rows.map(toDto), meta: pageMeta(total, parsed) };
    },

    getById(tx, id) {
      return repo.findById(tx, id) ?? null;
    },

    getMany(tx, ids) {
      const unique = [...new Set(ids)];
      if (unique.length === 0) return new Map();
      const rows = repo.list(tx, { ids: unique });
      return new Map(rows.map((row) => [row.id, row]));
    },

    requireActiveEquipmentType(tx, id) {
      const row = repo.findById(tx, id);
      if (!row) throw new NotFoundError("Equipment type not found.");
      if (!row.isActive) {
        throw new ValidationError("Equipment type is inactive.", {
          entity: "EQUIPMENT_TYPE",
          id,
          isActive: false,
        });
      }
      const active: ActiveEquipmentType = {
        id: row.id,
        name: row.name,
        category: row.category,
        trackingMode: row.trackingMode,
        unitOfMeasure: row.unitOfMeasure,
      };
      return active;
    },
  };
}
