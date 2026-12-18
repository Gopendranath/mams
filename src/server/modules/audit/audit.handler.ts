import { collection } from "@/lib/api";
import { apiRoute } from "@/lib/http";
import { pageMeta } from "@/lib/pagination";
import { parseQuery } from "@/lib/validation";
import { withReadTransaction } from "@/server/db/tx";
import {
  type RequireAuth,
  baseScopeFilter,
  requireBaseScope,
  requirePermission,
  sessionAuthPort,
} from "./audit.auth-port";
import { toAuditLogDto } from "./audit.mapper";
import { findAuditLogPage } from "./audit.repository";
import { auditQuerySchema } from "./audit.schema";

export interface AuditLogsDeps {
  requireAuth: RequireAuth;
}

/**
 * `GET /api/v1/audit-logs` (LLD 09 §7.1, §9.1). Guard order follows LLD 02:
 * authenticate (401) → permission (403) → validate → base scope (404). The
 * scope predicate is applied in SQL by the repository.
 */
export function createAuditLogsGet(
  deps: AuditLogsDeps = { requireAuth: sessionAuthPort },
) {
  return apiRoute(async (req) => {
    const ctx = await deps.requireAuth(req);
    requirePermission(ctx, "audit:read");

    const query = parseQuery(req.nextUrl, auditQuerySchema);
    if (query.baseId !== undefined) {
      requireBaseScope(ctx, query.baseId);
    }

    const scope = baseScopeFilter(ctx);
    const { rows, total } = withReadTransaction((tx) =>
      findAuditLogPage(tx, query, scope),
    );

    return collection(rows.map(toAuditLogDto), pageMeta(total, query));
  });
}
