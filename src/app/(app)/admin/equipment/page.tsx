import { Wrench } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { AccessRestricted } from "@/components/admin/access-restricted";
import { EquipmentFormDialog } from "@/components/admin/equipment-form-dialog";
import { EquipmentTable } from "@/components/admin/equipment-table";
import { type FilterControl, FilterBar } from "@/components/admin/filter-bar";
import { Pagination } from "@/components/admin/pagination";
import { toQueryObject } from "@/components/admin/search-params";
import { DataTableShell } from "@/components/domain/data-table-shell";
import { EmptyState } from "@/components/domain/empty-state";
import { PageHeader } from "@/components/domain/page-header";
import { Button } from "@/components/ui/button";
import { hasPermission } from "@/server/authorization/permissions";
import {
  getEquipmentTypeService,
  type EquipmentTypeListQuery,
} from "@/server/modules/equipment-catalog";
import { equipmentTypeListQuerySchema } from "@/server/modules/equipment-catalog/schema";
import { requirePageAuth } from "@/server/session";

export const metadata: Metadata = { title: "Equipment" };

const FALLBACK_QUERY: EquipmentTypeListQuery = {
  page: 1,
  pageSize: 25,
  sortBy: "name",
  sortDir: "asc",
};

const CATEGORY_OPTIONS = [
  { value: "VEHICLE", label: "Vehicle" },
  { value: "WEAPON", label: "Weapon" },
  { value: "AMMUNITION", label: "Ammunition" },
  { value: "OTHER", label: "Other" },
] as const;

export default async function EquipmentPage({
  searchParams,
}: PageProps<"/admin/equipment">) {
  const ctx = await requirePageAuth();

  if (!hasPermission(ctx.user.role, "equipment:read")) {
    return (
      <div className="flex flex-col gap-8">
        <PageHeader
          title="Equipment"
          description="The equipment catalogue shared by every base."
        />
        <AccessRestricted
          title="Equipment access required"
          description="Your role cannot read the equipment catalog."
        />
      </div>
    );
  }

  const raw = await searchParams;
  const parsedQuery = equipmentTypeListQuerySchema.safeParse(
    toQueryObject(raw),
  );
  const query = parsedQuery.success ? parsedQuery.data : FALLBACK_QUERY;
  const page = getEquipmentTypeService().list(query);
  const canManage = hasPermission(ctx.user.role, "equipment:manage");

  const filterValues = {
    q: query.q,
    category: query.category,
    trackingMode: query.trackingMode,
    isActive: query.isActive === undefined ? undefined : String(query.isActive),
    sortBy: query.sortBy,
    sortDir: query.sortDir,
  };
  const hasFilters = Boolean(
    query.q ||
      query.category ||
      query.trackingMode ||
      query.isActive !== undefined,
  );

  const controls: FilterControl[] = [
    { kind: "text", name: "q", label: "Search", placeholder: "Name" },
    {
      kind: "select",
      name: "category",
      label: "Category",
      allLabel: "All categories",
      options: [...CATEGORY_OPTIONS],
    },
    {
      kind: "select",
      name: "trackingMode",
      label: "Tracking",
      allLabel: "All modes",
      options: [
        { value: "QUANTITY", label: "Quantity" },
        { value: "SERIALIZED", label: "Serialized" },
      ],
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
    <div className="flex flex-col gap-8">
      <PageHeader
        title="Equipment"
        description={
          canManage
            ? "The shared catalog. Types are deactivated, never deleted, so history stays readable."
            : "The shared catalog. Only an administrator can change it."
        }
        actions={canManage ? <EquipmentFormDialog /> : undefined}
      />

      <DataTableShell
        toolbar={
          <FilterBar
            basePath="/admin/equipment"
            values={filterValues}
            controls={controls}
          />
        }
        footer={
          <Pagination
            page={page.meta.page}
            pageSize={page.meta.pageSize}
            total={page.meta.total}
            basePath="/admin/equipment"
            params={{ ...filterValues, pageSize: String(page.meta.pageSize) }}
          />
        }
        emptyState={
          page.items.length === 0 ? (
            <EmptyState
              headingLevel={3}
              icon={Wrench}
              title={
                hasFilters
                  ? "No equipment matches these filters"
                  : "No equipment yet"
              }
              description={
                hasFilters
                  ? "Try a different search, or clear the filters to see the whole catalog."
                  : canManage
                    ? "Create the first equipment type so purchases and transfers have something to move."
                    : "The catalog is empty. An administrator can add equipment types."
              }
              action={
                hasFilters ? (
                  <Button asChild variant="outline">
                    <Link href="/admin/equipment">Clear filters</Link>
                  </Button>
                ) : canManage ? (
                  <EquipmentFormDialog />
                ) : undefined
              }
            />
          ) : undefined
        }
      >
        <EquipmentTable equipment={page.items} canManage={canManage} />
      </DataTableShell>
    </div>
  );
}
