import { ScrollText, SearchX } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { AccessRestricted } from "@/components/admin/access-restricted";
import { type FilterControl, FilterBar } from "@/components/admin/filter-bar";
import { humanizeEnum } from "@/components/admin/format";
import { listBaseOptions } from "@/components/admin/base-options.server";
import { Pagination } from "@/components/admin/pagination";
import { toQueryObject } from "@/components/admin/search-params";
import { AuditTable } from "@/components/audit/audit-table";
import { DataTableShell } from "@/components/domain/data-table-shell";
import { EmptyState } from "@/components/domain/empty-state";
import { PageHeader } from "@/components/domain/page-header";
import { Button } from "@/components/ui/button";
import { hasPermission } from "@/server/authorization/permissions";
import { baseScopeFilter, inBaseScope } from "@/server/authorization/scope";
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

export default async function AuditPage({ searchParams }: PageProps<"/audit">) {
  const ctx = await requirePageAuth();

  if (!hasPermission(ctx.user.role, "audit:read")) {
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

  const raw = await searchParams;
  const parsed = auditQuerySchema.safeParse(toQueryObject(raw));
  const query: AuditQuery = parsed.success ? parsed.data : FALLBACK_QUERY;

  const bases = listBaseOptions(ctx);
  const baseNames: Record<string, string> = {};
  for (const base of bases) baseNames[base.id] = base.name;

  const baseAllowed =
    query.baseId === undefined ||
    (inBaseScope(ctx.scope, query.baseId) &&
      bases.some((base) => base.id === query.baseId));

  if (!baseAllowed) {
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

  const scope = baseScopeFilter(ctx);
  const { rows, total } = withReadTransaction((tx) =>
    findAuditLogPage(tx, query, scope),
  );
  const entries = rows.map(toAuditLogDto);

  const filterValues = {
    baseId: query.baseId,
    actorId: query.actorId,
    action: query.action,
    entityType: query.entityType,
    from: query.from,
    to: query.to,
    order: query.order,
  };
  const hasFilters = Boolean(
    query.baseId ||
      query.actorId ||
      query.action ||
      query.entityType ||
      query.from ||
      query.to,
  );

  const controls: FilterControl[] = [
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
            controls={controls}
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
            <EmptyState
              headingLevel={3}
              icon={ScrollText}
              title={
                hasFilters ? "No audit entries match" : "No audit entries yet"
              }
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
          ) : undefined
        }
      >
        <AuditTable entries={entries} baseNames={baseNames} />
      </DataTableShell>
    </div>
  );
}
