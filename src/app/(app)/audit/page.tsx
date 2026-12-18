import { ScrollText, SearchX } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { AccessRestricted } from "@/components/admin/access-restricted";
import { type FilterControl, FilterBar } from "@/components/admin/filter-bar";
import { humanizeEnum } from "@/components/admin/format";
import { listBaseOptions } from "@/components/admin/base-options.server";
import { Pagination } from "@/components/admin/pagination";
import {
  type RawSearchParams,
  toQueryObject,
} from "@/components/admin/search-params";
import type { BaseOption } from "@/components/admin/types";
import { AuditTable } from "@/components/audit/audit-table";
import { DataTableShell } from "@/components/domain/data-table-shell";
import { EmptyState } from "@/components/domain/empty-state";
import { PageHeader } from "@/components/domain/page-header";
import { Button } from "@/components/ui/button";
import { hasPermission } from "@/server/authorization/permissions";
import { baseScopeFilter, inBaseScope } from "@/server/authorization/scope";
import type { AuthContext } from "@/server/authorization/types";
import { withReadTransaction } from "@/server/db/tx";
import { toAuditLogDto } from "@/server/modules/audit/audit.mapper";
import { findAuditLogPage } from "@/server/modules/audit/audit.repository";
import { auditQuerySchema } from "@/server/modules/audit/audit.schema";
import {
  AUDIT_ACTIONS,
  AUDIT_ENTITY_TYPES,
  type AuditQuery,
} from "@/server/modules/audit/audit.types";
import { requirePageAuth } from "@/server/session";

export const metadata: Metadata = { title: "Audit" };

const FALLBACK_QUERY: AuditQuery = {
  page: 1,
  pageSize: 25,
  order: "desc",
};

function resolveQuery(raw: RawSearchParams): AuditQuery {
  const parsed = auditQuerySchema.safeParse(toQueryObject(raw));
  return parsed.success ? parsed.data : FALLBACK_QUERY;
}

function baseNamesFor(bases: BaseOption[]): Record<string, string> {
  const names: Record<string, string> = {};
  for (const base of bases) names[base.id] = base.name;
  return names;
}

function isBaseAllowed(
  ctx: AuthContext,
  bases: BaseOption[],
  baseId: string | undefined,
): boolean {
  return (
    baseId === undefined ||
    (inBaseScope(ctx.scope, baseId) && bases.some((base) => base.id === baseId))
  );
}

function filterValuesFor(query: AuditQuery) {
  return {
    baseId: query.baseId,
    actorId: query.actorId,
    action: query.action,
    entityType: query.entityType,
    from: query.from,
    to: query.to,
    // `desc` is the schema default and the "all" sentinel option ("Newest
    // first") has no matching item for it, so a literal `desc` would leave the
    // ORDER select blank. Only a non-default order needs to be carried.
    order: query.order === "desc" ? undefined : query.order,
  };
}

function hasActiveFilters(query: AuditQuery): boolean {
  return Boolean(
    query.baseId ||
      query.actorId ||
      query.action ||
      query.entityType ||
      query.from ||
      query.to,
  );
}

function controlsFor(bases: BaseOption[]): FilterControl[] {
  return [
    {
      kind: "select",
      name: "baseId",
      label: "Base",
      allLabel: "All bases",
      options: bases.map((base) => ({
        value: base.id,
        label: `${base.code} · ${base.name}${base.isActive ? "" : " (inactive)"}`,
      })),
    },
    {
      kind: "select",
      name: "action",
      label: "Action",
      allLabel: "All actions",
      options: AUDIT_ACTIONS.map((action) => ({
        value: action,
        label: humanizeEnum(action),
      })),
    },
    {
      kind: "select",
      name: "entityType",
      label: "Entity",
      allLabel: "All entities",
      options: AUDIT_ENTITY_TYPES.map((entity) => ({
        value: entity,
        label: humanizeEnum(entity),
      })),
    },
    {
      kind: "text",
      name: "actorId",
      label: "Actor ID",
      placeholder: "User ID",
    },
    { kind: "date", name: "from", label: "From" },
    { kind: "date", name: "to", label: "To" },
    {
      kind: "select",
      name: "order",
      label: "Order",
      allLabel: "Newest first",
      options: [{ value: "asc", label: "Oldest first" }],
    },
  ];
}

function AuditAccessRestricted() {
  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title="Audit"
        description="Every recorded action with its actor, timestamp and reference."
      />
      <AccessRestricted
        title="Audit access is restricted"
        description="Logistics officers cannot read the audit log. Administrators see every base; base commanders see the bases granted to them."
      />
    </div>
  );
}

function AuditBaseUnavailable() {
  return (
    <div className="flex flex-col gap-8">
      <PageHeader title="Audit" description="Filtered audit history." />
      <div className="rounded-xl bg-card p-6 shadow-card">
        <EmptyState
          icon={SearchX}
          title="Base not found"
          description="That base does not exist or is outside your scope, so no audit entries are shown."
          action={
            <Button asChild variant="outline">
              <Link href="/audit">Clear the base filter</Link>
            </Button>
          }
        />
      </div>
    </div>
  );
}

function AuditEmptyState({ hasFilters }: { hasFilters: boolean }) {
  return (
    <EmptyState
      headingLevel={3}
      icon={ScrollText}
      title={hasFilters ? "No audit entries match" : "No audit entries yet"}
      description={
        hasFilters
          ? "Try a different action, base or date range, or clear the filters."
          : "Actions appear here as they are recorded. Nothing has been recorded in your scope yet."
      }
      action={
        hasFilters ? (
          <Button asChild variant="outline">
            <Link href="/audit">Clear filters</Link>
          </Button>
        ) : undefined
      }
    />
  );
}

export default async function AuditPage({ searchParams }: PageProps<"/audit">) {
  const ctx = await requirePageAuth();

  if (!hasPermission(ctx.user.role, "audit:read")) {
    return <AuditAccessRestricted />;
  }

  const query = resolveQuery(await searchParams);
  const bases = listBaseOptions(ctx);

  if (!isBaseAllowed(ctx, bases, query.baseId)) {
    return <AuditBaseUnavailable />;
  }

  const { rows, total } = withReadTransaction((tx) =>
    findAuditLogPage(tx, query, baseScopeFilter(ctx)),
  );
  const entries = rows.map(toAuditLogDto);
  const filterValues = filterValuesFor(query);
  const hasFilters = hasActiveFilters(query);

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title="Audit"
        description={
          ctx.user.role === "ADMIN"
            ? "Every recorded action across all bases. Rows are append-only; details show the before and after snapshots."
            : "Actions recorded at the bases granted to you. Rows are append-only; details show the before and after snapshots."
        }
      />

      <DataTableShell
        toolbar={
          <FilterBar
            basePath="/audit"
            values={filterValues}
            controls={controlsFor(bases)}
          />
        }
        footer={
          <Pagination
            page={query.page}
            pageSize={query.pageSize}
            total={total}
            basePath="/audit"
            params={{ ...filterValues, pageSize: String(query.pageSize) }}
          />
        }
        emptyState={
          entries.length === 0 ? (
            <AuditEmptyState hasFilters={hasFilters} />
          ) : undefined
        }
      >
        <AuditTable entries={entries} baseNames={baseNamesFor(bases)} />
      </DataTableShell>
    </div>
  );
}
