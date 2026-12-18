import { Users as UsersIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { DataTableShell } from "@/components/domain/data-table-shell";
import { EmptyState } from "@/components/domain/empty-state";
import { PageHeader } from "@/components/domain/page-header";
import { AccessRestricted } from "@/components/admin/access-restricted";
import { BaseOptionsProvider } from "@/components/admin/base-options-provider";
import { CreateUserDialog } from "@/components/admin/create-user-dialog";
import { type FilterControl, FilterBar } from "@/components/admin/filter-bar";
import { listBaseOptions } from "@/components/admin/base-options.server";
import { Pagination } from "@/components/admin/pagination";
import { toQueryObject } from "@/components/admin/search-params";
import { UsersTable } from "@/components/admin/users-table";
import { Button } from "@/components/ui/button";
import { hasPermission } from "@/server/authorization/permissions";
import {
  getUserAdminService,
  type ListUsersQuery,
} from "@/server/modules/users";
import { listUsersQuerySchema } from "@/server/modules/users/schema";
import { requirePageAuth } from "@/server/session";
import { ROLE_LABELS, roleLabel } from "@/lib/roles";

export const metadata: Metadata = { title: "Users" };

const FALLBACK_QUERY: ListUsersQuery = {
  page: 1,
  pageSize: 25,
  sort: "name",
  order: "asc",
};

export default async function UsersPage({
  searchParams,
}: PageProps<"/admin/users">) {
  const ctx = await requirePageAuth();

  if (!hasPermission(ctx.user.role, "user:manage")) {
    return (
      <div className="flex flex-col gap-8">
        <PageHeader
          title="Users"
          description="Accounts, roles and base access."
        />
        <AccessRestricted
          title="Administrator access required"
          description={`User administration is limited to administrators. You are signed in as ${roleLabel(ctx.user.role)}.`}
        />
      </div>
    );
  }

  const raw = await searchParams;
  const parsedQuery = listUsersQuerySchema.safeParse(toQueryObject(raw));
  const query = parsedQuery.success ? parsedQuery.data : FALLBACK_QUERY;

  const page = await getUserAdminService().listUsers(ctx, query);
  const bases = listBaseOptions(ctx);

  const filterValues = {
    q: query.q,
    role: query.role,
    isActive: query.isActive === undefined ? undefined : String(query.isActive),
    sort: query.sort,
    order: query.order,
  };
  const hasFilters = Boolean(
    query.q || query.role || query.isActive !== undefined,
  );

  const controls: FilterControl[] = [
    {
      kind: "text",
      name: "q",
      label: "Search",
      placeholder: "Name or email",
    },
    {
      kind: "select",
      name: "role",
      label: "Role",
      allLabel: "All roles",
      options: Object.entries(ROLE_LABELS).map(([value, label]) => ({
        value,
        label,
      })),
    },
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
    <BaseOptionsProvider bases={bases}>
      <div className="flex flex-col gap-8">
        <PageHeader
          title="Users"
          description="Accounts, roles and base access. Every change is audited and revokes the target's sessions."
          actions={<CreateUserDialog />}
        />

        <DataTableShell
          toolbar={
            <FilterBar
              basePath="/admin/users"
              values={filterValues}
              controls={controls}
            />
          }
          footer={
            <Pagination
              page={page.meta.page}
              pageSize={page.meta.pageSize}
              total={page.meta.total}
              basePath="/admin/users"
              params={{
                ...filterValues,
                pageSize: String(page.meta.pageSize),
              }}
            />
          }
          emptyState={
            page.items.length === 0 ? (
              <EmptyState
                headingLevel={3}
                icon={UsersIcon}
                title={
                  hasFilters ? "No users match these filters" : "No users yet"
                }
                description={
                  hasFilters
                    ? "Try a different search, or clear the filters to see every account."
                    : "Create the first account to give someone access to the system."
                }
                action={
                  hasFilters ? (
                    <Button asChild variant="outline">
                      <Link href="/admin/users">Clear filters</Link>
                    </Button>
                  ) : (
                    <CreateUserDialog />
                  )
                }
              />
            ) : undefined
          }
        >
          <UsersTable users={page.items} currentUserId={ctx.user.id} />
        </DataTableShell>
      </div>
    </BaseOptionsProvider>
  );
}
