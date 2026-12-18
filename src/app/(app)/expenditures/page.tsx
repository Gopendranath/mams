import { Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ExpendituresFilters } from "@/components/allocations/expenditures-filters";
import { ExpendituresList } from "@/components/allocations/expenditures-list";
import {
  hrefWithParams,
  parseExpenditureFilters,
} from "@/components/allocations/filters";
import {
  loadBaseOptions,
  loadEquipmentOptions,
} from "@/components/allocations/server-data";
import { PageHeader } from "@/components/domain/page-header";
import { Button } from "@/components/ui/button";
import { hasPermission } from "@/server/authorization/permissions";
import { getExpenditureService } from "@/server/modules/expenditures/service";
import { requirePageAuth } from "@/server/session";

export const metadata: Metadata = { title: "Expenditures" };

const PAGE_SIZE = 25;

export default async function ExpendituresPage(
  props: PageProps<"/expenditures">,
) {
  const ctx = await requirePageAuth();
  const searchParams = await props.searchParams;
  const bases = loadBaseOptions(ctx);
  const equipment = loadEquipmentOptions();

  const filters = parseExpenditureFilters(
    searchParams,
    new Set(bases.map((base) => base.id)),
    new Set(equipment.map((type) => type.id)),
  );

  const page = await getExpenditureService().list(ctx, {
    ...filters.query,
    pageSize: PAGE_SIZE,
    sort: "expended_at",
    order: "desc",
  });

  const totalPages = Math.max(1, Math.ceil(page.meta.total / PAGE_SIZE));
  if (filters.query.page > totalPages) {
    redirect(
      hrefWithParams("/expenditures", {
        baseId: filters.values.baseId || undefined,
        equipmentTypeId: filters.values.equipmentTypeId || undefined,
        from: filters.values.from || undefined,
        to: filters.values.to || undefined,
        q: filters.values.q || undefined,
        page: totalPages,
      }),
    );
  }

  const baseNames = new Map(bases.map((base) => [base.id, base.name]));
  const rows = page.items.map((row) => ({
    ...row,
    baseName: baseNames.get(row.baseId) ?? row.baseId,
  }));
  const canCreate = hasPermission(ctx.user.role, "expenditure:create");

  return (
    <div className="flex flex-col gap-6 md:gap-8">
      <PageHeader
        title="Expenditures"
        description="Stock permanently consumed or written off, with the reason and the base that lost it."
        actions={
          canCreate ? (
            <Button asChild className="min-h-11 md:min-h-9">
              <Link href="/expenditures/new">
                <Plus aria-hidden="true" />
                Record expenditure
              </Link>
            </Button>
          ) : undefined
        }
      />
      <ExpendituresFilters
        bases={bases}
        equipment={equipment}
        filters={filters}
      />
      <ExpendituresList
        rows={rows}
        canCreate={canCreate}
        filtered={filters.active}
        pagination={{
          path: "/expenditures",
          params: {
            baseId: filters.values.baseId || undefined,
            equipmentTypeId: filters.values.equipmentTypeId || undefined,
            from: filters.values.from || undefined,
            to: filters.values.to || undefined,
            q: filters.values.q || undefined,
          },
          page: filters.query.page,
          pageSize: PAGE_SIZE,
          total: page.meta.total,
        }}
      />
    </div>
  );
}
