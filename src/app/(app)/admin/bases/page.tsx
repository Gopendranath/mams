import { Building2 } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { AccessRestricted } from "@/components/admin/access-restricted";
import { BaseFormDialog } from "@/components/admin/base-form-dialog";
import { BasesTable } from "@/components/admin/bases-table";
import { type FilterControl, FilterBar } from "@/components/admin/filter-bar";
import { Pagination } from "@/components/admin/pagination";
import { toQueryObject } from "@/components/admin/search-params";
import { DataTableShell } from "@/components/domain/data-table-shell";
import { EmptyState } from "@/components/domain/empty-state";
import { PageHeader } from "@/components/domain/page-header";
import { Button } from "@/components/ui/button";
import { hasPermission } from "@/server/authorization/permissions";
import { getBaseService, type BaseListQuery } from "@/server/modules/bases";
import { baseListQuerySchema } from "@/server/modules/bases/schema";
import { requirePageAuth } from "@/server/session";

export const metadata: Metadata = { title: "Bases" };

const FALLBACK_QUERY: BaseListQuery = {
  page: 1,
  pageSize: 25,
  sortBy: "name",
  sortDir: "asc",
};

export default async function BasesPage({
  searchParams,
}: PageProps<"/admin/bases">) {
  const ctx = await requirePageAuth();

  if (!hasPermission(ctx.user.role, "base:read")) {
    return (
      <div className="flex flex-col gap-8">
        <PageHeader
          title="Bases"
          description="Bases and the stock they hold."
        />
        <AccessRestricted
          title="Base access required"
          description="Your account has no base scope, so there is nothing to list."
        />
      </div>
    );
  }

  const raw = await searchParams;
  const parsedQuery = baseListQuerySchema.safeParse(toQueryObject(raw));
  const query = parsedQuery.success ? parsedQuery.data : FALLBACK_QUERY;
  const page = getBaseService().list(ctx, query);
  const canManage = hasPermission(ctx.user.role, "base:manage");

  const filterValues = {
    q: query.q,
    isActive: query.isActive === undefined ? undefined : String(query.isActive),
    sortBy: query.sortBy,
    sortDir: query.sortDir,
  };
  const hasFilters = Boolean(query.q || query.isActive !== undefined);

  const controls: FilterControl[] = [
    { kind: "text", name: "q", label: "Search", placeholder: "Code or name" },
    {
      kind: "select",
      name: "isActive",
      label: "Status",
      allLabel: "All statuses",
      options: [
        { value: "true", label: "Active" },
        { value: "false", label: "Inactive" },
      ],
    },
  ];

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title="Bases"
        description={
          canManage
            ? "Every base in the system. Codes are permanent; bases are deactivated, never deleted."
            : "The bases in your scope. Only an administrator can change them."
        }
        actions={canManage ? <BaseFormDialog /> : undefined}
      />

      <DataTableShell
        toolbar={
          <FilterBar
            basePath="/admin/bases"
            values={filterValues}
            controls={controls}
          />
        }
        footer={
          <Pagination
            page={page.meta.page}
            pageSize={page.meta.pageSize}
            total={page.meta.total}
            basePath="/admin/bases"
            params={{ ...filterValues, pageSize: String(page.meta.pageSize) }}
          />
        }
        emptyState={
          page.items.length === 0 ? (
            <EmptyState
              headingLevel={3}
              icon={Building2}
              title={
                hasFilters ? "No bases match these filters" : "No bases yet"
              }
              description={
                hasFilters
                  ? "Try a different search, or clear the filters to see every base."
                  : canManage
                    ? "Create the first base so stock and users have somewhere to belong."
                    : "No base has been granted to your account yet. Ask an administrator."
              }
              action={
                hasFilters ? (
                  <Button asChild variant="outline">
                    <Link href="/admin/bases">Clear filters</Link>
                  </Button>
                ) : canManage ? (
                  <BaseFormDialog />
                ) : undefined
              }
            />
          ) : undefined
        }
      >
        <BasesTable bases={page.items} canManage={canManage} />
      </DataTableShell>
    </div>
  );
}
