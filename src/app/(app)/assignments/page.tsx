import { Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AssignmentsFilters } from "@/components/allocations/assignments-filters";
import { AssignmentsList } from "@/components/allocations/assignments-list";
import {
  hrefWithParams,
  parseAssignmentFilters,
} from "@/components/allocations/filters";
import { loadBaseOptions } from "@/components/allocations/server-data";
import type { AssignmentRowView } from "@/components/allocations/types";
import { PageHeader } from "@/components/domain/page-header";
import { Button } from "@/components/ui/button";
import { hasPermission } from "@/server/authorization/permissions";
import { getAssignmentService } from "@/server/modules/assignments/service";
import { requirePageAuth } from "@/server/session";

export const metadata: Metadata = { title: "Assignments" };

const PAGE_SIZE = 25;

/**
 * Assignments ledger. Filters and pagination live in the URL; the page reads
 * them, asks the assignment service for one page, and renders the result.
 * Hiding actions by role is usability only: the REST command stays
 * authoritative (HLD 6.5).
 */
export default async function AssignmentsPage(
  props: PageProps<"/assignments">,
) {
  const ctx = await requirePageAuth();
  const searchParams = await props.searchParams;
  const bases = loadBaseOptions(ctx);
  const filters = parseAssignmentFilters(
    searchParams,
    new Set(bases.map((base) => base.id)),
  );

  const service = getAssignmentService();
  const page = await service.list(ctx, {
    ...filters.query,
    pageSize: PAGE_SIZE,
    sort: "assigned_at",
    order: "desc",
  });

  const totalPages = Math.max(1, Math.ceil(page.meta.total / PAGE_SIZE));
  if (filters.query.page > totalPages) {
    redirect(
      hrefWithParams("/assignments", {
        baseId: filters.values.baseId || undefined,
        status: filters.values.status || undefined,
        from: filters.values.from || undefined,
        to: filters.values.to || undefined,
        q: filters.values.q || undefined,
        page: totalPages,
      }),
    );
  }

  const baseNames = new Map(bases.map((base) => [base.id, base.name]));
  const rows: AssignmentRowView[] = await Promise.all(
    page.items.map(async (row) => {
      // The list DTO carries no line count; the detail read supplies it.
      let itemCount = 0;
      try {
        itemCount = (await service.getById(ctx, row.id)).items.length;
      } catch {
        itemCount = 0;
      }
      return {
        ...row,
        baseName: baseNames.get(row.baseId) ?? row.baseId,
        itemCount,
      };
    }),
  );

  const canCreate = hasPermission(ctx.user.role, "assignment:create");

  return (
    <div className="flex flex-col gap-6 md:gap-8">
      <PageHeader
        title="Assignments"
        description="Kit and equipment issued to personnel, with every return kept as an append-only event."
        actions={
          canCreate ? (
            <Button asChild className="min-h-11 md:min-h-9">
              <Link href="/assignments/new">
                <Plus aria-hidden="true" />
                Assign equipment
              </Link>
            </Button>
          ) : undefined
        }
      />
      <AssignmentsFilters bases={bases} filters={filters} />
      <AssignmentsList
        rows={rows}
        canCreate={canCreate}
        filtered={filters.active}
        pagination={{
          path: "/assignments",
          params: {
            baseId: filters.values.baseId || undefined,
            status: filters.values.status || undefined,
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
