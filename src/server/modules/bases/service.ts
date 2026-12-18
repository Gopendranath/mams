import { type Clock, systemClock } from "@/lib/clock";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { newId } from "@/lib/ids";
import { createLogger } from "@/lib/logger";
import { pageMeta } from "@/lib/pagination";
import { requirePermission } from "@/server/authorization/guards";
import type { AuthContext } from "@/server/authorization/types";
import { baseScopeFilter } from "@/server/authorization/scope";
import { withReadTransaction, withTransaction } from "@/server/db/tx";
import { buildAuditEvent } from "@/server/modules/audit/audit.service";
import type { AuditService } from "@/server/modules/audit/audit.service";
import type { AuditContext } from "@/server/modules/audit/audit.types";
import * as repo from "./repository";
import {
  baseCreateSchema,
  baseListQuerySchema,
  baseUpdateSchema,
} from "./schema";
import type { ActiveBase, BaseDto, BaseRow, BaseService } from "./types";

export interface BaseServiceDeps {
  audit: AuditService;
  clock?: Clock;
}

function toDto(row: BaseRow): BaseDto {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    isActive: row.isActive,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** Bounded audit snapshot, never the full ORM row (LLD 03 §11). */
function auditSnapshot(row: BaseRow): {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
} {
  return { id: row.id, code: row.code, name: row.name, isActive: row.isActive };
}

function auditContext(ctx: AuthContext): AuditContext {
  return {
    actorId: ctx.user.id,
    correlationId: ctx.requestId,
    ipAddress: ctx.ipAddress ?? null,
    userAgent: ctx.userAgent ?? null,
  };
}

function codeConflict(): ConflictError {
  return new ConflictError("A base with this code already exists.", {
    field: "code",
  });
}

/** The UNIQUE index is the final arbiter; the pre-check is only friendlier. */
function isUniqueCodeViolation(error: unknown): boolean {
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
      message.includes("bases.code")
    ) {
      return true;
    }
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

/**
 * Base master data (LLD 03). Commands re-assert `base:manage` at the service
 * seam, run in one `BEGIN IMMEDIATE` transaction and audit inside it; lists
 * re-assert `base:read` and filter by base scope in SQL.
 */
export function createBaseService(deps: BaseServiceDeps): BaseService {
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
      requirePermission(ctx, "base:manage");
      const data = baseCreateSchema.parse(input);
      const startedAt = performance.now();

      const created = withTransaction((tx) => {
        const code = data.code.toUpperCase();
        if (repo.findByCode(tx, code)) throw codeConflict();

        const now = clock.now().toISOString();
        const row: BaseRow = {
          id: newId(),
          code,
          name: data.name,
          isActive: true,
          createdAt: now,
          updatedAt: now,
        };
        try {
          repo.insert(tx, row);
        } catch (error) {
          if (isUniqueCodeViolation(error)) throw codeConflict();
          throw error;
        }

        record(tx, ctx, {
          action: "BASE_CREATED",
          entityType: "BASE",
          entityId: row.id,
          baseId: row.id,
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
          entity: "base",
          entityId: created.id,
          changedFields: ["code", "name"],
          durationMs: Math.round(performance.now() - startedAt),
        },
        "master_data.created",
      );
      return toDto(created);
    },

    update(ctx, id, input) {
      requirePermission(ctx, "base:manage");
      const data = baseUpdateSchema.parse(input);
      const startedAt = performance.now();

      const { updated, changedFields } = withTransaction((tx) => {
        const before = repo.findById(tx, id);
        if (!before) throw new NotFoundError("Base not found.");

        const after: BaseRow = {
          ...before,
          ...(data.name !== undefined ? { name: data.name } : {}),
          ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
          updatedAt: clock.now().toISOString(),
        };
        const changed = repo.update(tx, id, {
          name: after.name,
          isActive: after.isActive,
          updatedAt: after.updatedAt,
        });
        if (changed === 0) throw new NotFoundError("Base not found.");

        record(tx, ctx, {
          action: "BASE_UPDATED",
          entityType: "BASE",
          entityId: id,
          baseId: id,
          before: auditSnapshot(before),
          after: auditSnapshot(after),
        });

        const changedFields: string[] = [];
        if (after.name !== before.name) changedFields.push("name");
        if (after.isActive !== before.isActive) changedFields.push("isActive");
        return { updated: after, changedFields };
      });

      logger(
        "info",
        {
          event: "master_data.updated",
          requestId: ctx.requestId,
          actorId: ctx.user.id,
          entity: "base",
          entityId: updated.id,
          changedFields,
          durationMs: Math.round(performance.now() - startedAt),
        },
        "master_data.updated",
      );
      return toDto(updated);
    },

    list(ctx, query) {
      requirePermission(ctx, "base:read");
      // The schema accepts both raw query strings and normalized booleans,
      // so it is safe to validate again at the service boundary.
      const parsed = baseListQuerySchema.parse(query);
      const filter = {
        isActive: parsed.isActive,
        q: parsed.q,
        scope: baseScopeFilter(ctx),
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

    requireActiveBase(tx, id) {
      const row = repo.findById(tx, id);
      if (!row) throw new NotFoundError("Base not found.");
      if (!row.isActive) {
        throw new ValidationError("Base is inactive.", {
          entity: "BASE",
          id,
          isActive: false,
        });
      }
      const active: ActiveBase = { id: row.id, code: row.code, name: row.name };
      return active;
    },
  };
}
