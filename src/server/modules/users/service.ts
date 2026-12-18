import { hashPassword } from "better-auth/crypto";
import { type Clock, systemClock } from "@/lib/clock";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { newId } from "@/lib/ids";
import { type Paged, pageMeta } from "@/lib/pagination";
import type { Role } from "@/lib/roles";
import {
  type AuditContext,
  type AuditSink,
  buildAuditEvent,
} from "@/server/audit/audit-sink";
import { revokeCachedSessions } from "@/server/auth";
import { requirePermission } from "@/server/authorization/guards";
import { isRole } from "@/server/authorization/permissions";
import type { AuthContext } from "@/server/authorization/types";
import { getDb } from "@/server/db";
import { withTransaction } from "@/server/db/tx";
import { createCredentialUser } from "./credential-provisioner";
import * as repo from "./repository";
import { revokeAllForUser } from "./session-store";
import type {
  CreateUserInput,
  ListUsersQuery,
  ReplaceBaseAccessInput,
  UpdateUserInput,
  UserAdminService,
  UserSummary,
} from "./types";

export interface UserAdminDeps {
  audit: AuditSink;
  clock?: Clock;
}

function normalizeRole(value: string | null): Role {
  // Fail closed: an unknown stored role has no Admin authority.
  return isRole(value) ? value : "LOGISTICS_OFFICER";
}

function toSummary(row: repo.UserRow, baseIds: string[]): UserSummary {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: normalizeRole(row.role),
    isActive: row.isActive === true,
    baseIds,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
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

function unique(ids: string[]): string[] {
  return [...new Set(ids)];
}

function findUnknownBaseIds(
  executor: repo.DbExecutor,
  baseIds: string[],
): string[] {
  const known = new Set(repo.existingBaseIds(executor, baseIds));
  return baseIds.filter((id) => !known.has(id)).sort();
}

function isUniqueEmailViolation(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const { code, message } = error as { code?: unknown; message?: unknown };
  return (
    typeof code === "string" &&
    code.startsWith("SQLITE_CONSTRAINT") &&
    typeof message === "string" &&
    message.includes("user.email")
  );
}

function duplicateEmail(): ConflictError {
  return new ConflictError("A user with this email already exists.", {
    field: "email",
  });
}

/**
 * Admin-only user administration (LLD 02 §6.3, §8). Every command re-asserts
 * `user:manage` at entry, runs in one `BEGIN IMMEDIATE` transaction and writes
 * its audit events inside that transaction.
 */
export function createUserAdminService(deps: UserAdminDeps): UserAdminService {
  const clock = deps.clock ?? systemClock;
  const audit = deps.audit;

  function record(
    tx: Parameters<AuditSink["record"]>[0],
    ctx: AuthContext,
    fields: Parameters<typeof buildAuditEvent>[1],
  ): void {
    audit.record(tx, buildAuditEvent(auditContext(ctx), fields));
  }

  function summaryFor(executor: repo.DbExecutor, id: string): UserSummary {
    const row = repo.findUserById(executor, id);
    if (!row) throw new NotFoundError();
    return toSummary(row, repo.listBaseIdsForUser(executor, id));
  }

  return {
    async listUsers(
      ctx: AuthContext,
      query: ListUsersQuery,
    ): Promise<Paged<UserSummary>> {
      requirePermission(ctx, "user:manage");
      const { rows, total } = repo.listUsers(getDb(), query);

      const byUser = new Map<string, string[]>();
      for (const grant of repo.listBaseIdsForUsers(
        getDb(),
        rows.map((row) => row.id),
      )) {
        const list = byUser.get(grant.userId) ?? [];
        list.push(grant.baseId);
        byUser.set(grant.userId, list);
      }

      return {
        items: rows.map((row) => toSummary(row, byUser.get(row.id) ?? [])),
        meta: pageMeta(total, query),
      };
    },

    async createUser(
      ctx: AuthContext,
      input: CreateUserInput,
    ): Promise<UserSummary> {
      requirePermission(ctx, "user:manage");
      const email = input.email.toLowerCase();

      // Fast duplicate check; the unique index is the authoritative guard.
      if (repo.findUserByEmail(getDb(), email)) throw duplicateEmail();

      // CPU-bound hashing stays outside the transaction (contract §10).
      const passwordHash = await hashPassword(input.password);
      const now = clock.now().toISOString();

      try {
        return withTransaction((tx) => {
          if (repo.findUserByEmail(tx, email)) throw duplicateEmail();

          const baseIds = unique(input.baseIds);
          const unknown = findUnknownBaseIds(tx, baseIds);
          if (unknown.length > 0) {
            throw new ValidationError("One or more base IDs do not exist.", {
              unknownBaseIds: unknown,
            });
          }

          const id = newId();
          repo.insertUser(tx, {
            id,
            name: input.name,
            email,
            role: input.role,
            isActive: true,
          });
          createCredentialUser(tx, { userId: id, passwordHash });

          for (const baseId of baseIds) {
            repo.insertBaseAccess(tx, [
              {
                userId: id,
                baseId,
                grantedBy: ctx.user.id,
                createdAt: now,
              },
            ]);
          }

          record(tx, ctx, {
            action: "USER_CREATED",
            entityType: "USER",
            entityId: id,
            baseId: null,
            before: null,
            after: {
              name: input.name,
              email,
              role: input.role,
              isActive: true,
            },
          });
          for (const baseId of baseIds) {
            record(tx, ctx, {
              action: "BASE_ACCESS_GRANTED",
              entityType: "USER_BASE_ACCESS",
              entityId: id,
              baseId: null,
              before: null,
              after: { baseId },
            });
          }

          return summaryFor(tx, id);
        });
      } catch (error) {
        if (isUniqueEmailViolation(error)) throw duplicateEmail();
        throw error;
      }
    },

    async updateUser(
      ctx: AuthContext,
      userId: string,
      input: UpdateUserInput,
    ): Promise<UserSummary> {
      requirePermission(ctx, "user:manage");

      let revokeFor: string | undefined;
      const summary = withTransaction((tx) => {
        const target = repo.findUserById(tx, userId);
        if (!target) throw new NotFoundError();

        // Self check runs first: a sole Admin acting on themself always sees
        // SELF_MODIFICATION, never LAST_ADMIN (LLD 02 §5.2).
        if (
          target.id === ctx.user.id &&
          (input.role !== undefined || input.isActive !== undefined)
        ) {
          throw new ConflictError(
            "You cannot change your own role or status.",
            { reason: "SELF_MODIFICATION" },
          );
        }

        const currentRole = normalizeRole(target.role);
        const currentActive = target.isActive === true;
        const nextRole = input.role ?? currentRole;
        const nextActive = input.isActive ?? currentActive;
        const roleChanged = nextRole !== currentRole;
        const statusChanged = nextActive !== currentActive;

        const losesAdmin =
          currentRole === "ADMIN" &&
          currentActive &&
          (!nextActive || nextRole !== "ADMIN");
        if (losesAdmin && repo.countActiveAdmins(tx) <= 1) {
          throw new ConflictError(
            "The last active administrator cannot be demoted or deactivated.",
            { reason: "LAST_ADMIN" },
          );
        }

        const patch: Partial<{
          name: string;
          role: Role;
          isActive: boolean;
        }> = {};
        if (input.name !== undefined && input.name !== target.name) {
          patch.name = input.name;
        }
        if (roleChanged) patch.role = nextRole;
        if (statusChanged) patch.isActive = nextActive;

        if (Object.keys(patch).length === 0) {
          return summaryFor(tx, target.id);
        }

        repo.updateUser(tx, target.id, patch);

        if (patch.name !== undefined) {
          record(tx, ctx, {
            action: "USER_UPDATED",
            entityType: "USER",
            entityId: target.id,
            baseId: null,
            before: { name: target.name },
            after: { name: patch.name },
          });
        }
        if (roleChanged) {
          record(tx, ctx, {
            action: "USER_ROLE_CHANGED",
            entityType: "USER",
            entityId: target.id,
            baseId: null,
            before: { role: currentRole },
            after: { role: nextRole },
          });
        }
        if (statusChanged) {
          record(tx, ctx, {
            action: nextActive ? "USER_UPDATED" : "USER_DEACTIVATED",
            entityType: "USER",
            entityId: target.id,
            baseId: null,
            before: { isActive: currentActive },
            after: { isActive: nextActive },
          });
        }
        if (roleChanged || statusChanged) {
          const sessionCount = revokeAllForUser(tx, target.id);
          revokeFor = target.id;
          record(tx, ctx, {
            action: "SESSIONS_REVOKED",
            entityType: "USER",
            entityId: target.id,
            baseId: null,
            before: null,
            after: {
              reason: "ROLE_OR_STATUS_CHANGED",
              sessionCount,
            },
          });
        }

        return summaryFor(tx, target.id);
      });
      if (revokeFor) await revokeCachedSessions(revokeFor);
      return summary;
    },

    async replaceBaseAccess(
      ctx: AuthContext,
      userId: string,
      input: ReplaceBaseAccessInput,
    ): Promise<UserSummary> {
      requirePermission(ctx, "user:manage");
      const requested = unique(input.baseIds);
      if (requested.length !== input.baseIds.length) {
        throw new ValidationError("Duplicate base IDs are not allowed.", {
          field: ["baseIds"],
        });
      }

      const now = clock.now().toISOString();
      let revokeFor: string | undefined;
      const summary = withTransaction((tx) => {
        const target = repo.findUserById(tx, userId);
        if (!target) throw new NotFoundError();
        if (target.id === ctx.user.id) {
          throw new ConflictError("You cannot change your own base access.", {
            reason: "SELF_MODIFICATION",
          });
        }

        const current = repo.listBaseIdsForUser(tx, userId);
        const unknown = findUnknownBaseIds(tx, requested);
        if (unknown.length > 0) {
          throw new ValidationError("One or more base IDs do not exist.", {
            unknownBaseIds: unknown,
          });
        }

        const currentSet = new Set(current);
        const requestedSet = new Set(requested);
        const added = requested.filter((id) => !currentSet.has(id)).sort();
        const removed = current.filter((id) => !requestedSet.has(id)).sort();

        if (added.length > 0 || removed.length > 0) {
          repo.deleteBaseAccess(tx, userId, removed);
          repo.insertBaseAccess(
            tx,
            added.map((baseId) => ({
              userId,
              baseId,
              grantedBy: ctx.user.id,
              createdAt: now,
            })),
          );

          for (const baseId of added) {
            record(tx, ctx, {
              action: "BASE_ACCESS_GRANTED",
              entityType: "USER_BASE_ACCESS",
              entityId: userId,
              baseId: null,
              before: null,
              after: { baseId },
            });
          }
          for (const baseId of removed) {
            record(tx, ctx, {
              action: "BASE_ACCESS_REVOKED",
              entityType: "USER_BASE_ACCESS",
              entityId: userId,
              baseId: null,
              before: { baseId },
              after: null,
            });
          }

          const sessionCount = revokeAllForUser(tx, userId);
          revokeFor = userId;
          record(tx, ctx, {
            action: "SESSIONS_REVOKED",
            entityType: "USER",
            entityId: userId,
            baseId: null,
            before: null,
            after: { reason: "BASE_ACCESS_CHANGED", sessionCount },
          });
        }

        return summaryFor(tx, userId);
      });
      if (revokeFor) await revokeCachedSessions(revokeFor);
      return summary;
    },
  };
}
