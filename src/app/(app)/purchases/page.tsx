import { Lock, Plus, ShoppingCart } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { DataTableShell } from "@/components/domain/data-table-shell";
import { EmptyState } from "@/components/domain/empty-state";
import { PageHeader } from "@/components/domain/page-header";
import { PurchaseFilters } from "@/components/purchases/purchase-filters";
import { PurchasePagination } from "@/components/purchases/purchase-pagination";
import {
  type PurchasesQueryParams,
  purchasesHref,
} from "@/components/purchases/purchase-pagination-href";
import { PurchaseTable } from "@/components/purchases/purchase-table";
import { Button } from "@/components/ui/button";
import type { Paged } from "@/lib/pagination";
import { hasPermission } from "@/server/authorization/permissions";
import type { AuthContext } from "@/server/authorization/types";
import { withReadTransaction } from "@/server/db/tx";
import { createRuntimePurchaseService } from "@/server/modules/purchases/runtime";
import { purchasesQuerySchema } from "@/server/modules/purchases/schema";
import type {
  ListPurchasesQuery,
  PurchaseSummaryDto,
} from "@/server/modules/purchases/types";
import { requirePageAuth } from "@/server/session";
import { listAllBases, listAllEquipmentTypes } from "./data";

export const metadata: Metadata = { title: "Purchases" };

const DESCRIPTION =
  "Stock received into a base from a supplier, recorded against the ledger.";

/** Only these query parameters reach the strict list schema. */
const LIST_PARAM_KEYS = [
  "page",
  "pageSize",
  "from",
  "to",
  "baseId",
  "equipmentTypeId",
  "q",
  "sort",
  "order",
] as const;

function pickListParams(
  searchParams: Record<string, string | string[] | undefined>,
): Record<string, string> {
  const raw: Record<string, string> = {};
  for (const key of LIST_PARAM_KEYS) {
    const value = searchParams[key];
    if (typeof value === "string" && value.length > 0) raw[key] = value;
  }
  return raw;
}

function parseListQuery(
  searchParams: Record<string, string | string[] | undefined>,
) {
  const raw = pickListParams(searchParams);
  // The same strict schema the API uses: invalid filters fall back to
  // defaults with a visible notice instead of failing the page.
  const parsed = purchasesQuerySchema.safeParse(raw);
  return {
    raw,
    query: parsed.success ? parsed.data : purchasesQuerySchema.parse({}),
    invalid: !parsed.success,
  };
}

function filterQueryFor(
  query: ListPurchasesQuery,
  raw: Record<string, string>,
): PurchasesQueryParams {
  return {
    from: query.from,
    to: query.to,
    baseId: query.baseId,
    equipmentTypeId: query.equipmentTypeId,
    q: query.q,
    sort: raw.sort,
    order: raw.order,
    pageSize: raw.pageSize,
  };
}

function hasActiveFilters(query: ListPurchasesQuery): boolean {
  return Boolean(
    query.from || query.to || query.baseId || query.equipmentTypeId || query.q,
  );
}

function hasNoBaseAccess(auth: AuthContext): boolean {
  return auth.scope.kind === "bases" && auth.scope.baseIds.size === 0;
}

function isBeyondLastPage(result: Paged<PurchaseSummaryDto>): boolean {
  return result.items.length === 0 && result.meta.total > 0;
}

function PurchasesAccessRestricted() {
  return (
    <div className="flex flex-col gap-8">
      <PageHeader title="Purchases" description={DESCRIPTION} />
      <div className="rounded-xl bg-card p-6 shadow-card">
        <EmptyState
          icon={Lock}
          title="Purchases are not available to your role"
          description="Ask an Admin if you need access to purchase records."
        />
      </div>
    </div>
  );
}

type PurchasesEmptyStateProps = {
  beyondLastPage: boolean;
  hasFilters: boolean;
  noBaseAccess: boolean;
  canCreate: boolean;
  total: number;
  firstPageHref: string;
};

function PurchasesEmptyState({
  beyondLastPage,
  hasFilters,
  noBaseAccess,
  canCreate,
  total,
  firstPageHref,
}: PurchasesEmptyStateProps) {
  if (beyondLastPage) {
    return (
      <EmptyState
        headingLevel={3}
        icon={ShoppingCart}
        title="This page is empty"
        description={`There are ${total} purchases, but none on this page.`}
        action={
          <Button asChild variant="outline">
            <Link href={firstPageHref}>Go to the first page</Link>
          </Button>
        }
      />
    );
  }

  if (hasFilters) {
    return (
      <EmptyState
        headingLevel={3}
        icon={ShoppingCart}
        title="No purchases match these filters"
        description="Try a wider date range, or clear the base and equipment filters."
        action={
          <Button asChild variant="outline">
            <Link href="/purchases">Clear filters</Link>
          </Button>
        }
      />
    );
  }

  if (noBaseAccess) {
    return (
      <EmptyState
        headingLevel={3}
        icon={ShoppingCart}
        title="No base access yet"
        description="Your account is not assigned to any base. Ask an Admin to grant access; purchases will appear here afterwards."
      />
    );
  }

  return (
    <EmptyState
      headingLevel={3}
      icon={ShoppingCart}
      title="No purchases recorded yet"
      description="Purchases posted here increase a base's on-hand stock in the ledger."
      action={
        canCreate ? (
          <Button asChild>
            <Link href="/purchases/new">Record purchase</Link>
          </Button>
        ) : undefined
      }
    />
  );
}

type PurchasesResultsProps = {
  result: Paged<PurchaseSummaryDto>;
  filterQuery: PurchasesQueryParams;
  emptyState: ReactNode;
};

function PurchasesResults({
  result,
  filterQuery,
  emptyState,
}: PurchasesResultsProps) {
  return (
    <DataTableShell
      emptyState={result.items.length === 0 ? emptyState : undefined}
      footer={
        result.items.length > 0 ? (
          <PurchasePagination
            page={result.meta.page}
            pageSize={result.meta.pageSize}
            total={result.meta.total}
            query={filterQuery}
          />
        ) : undefined
      }
    >
      {result.items.length > 0 ? <PurchaseTable rows={result.items} /> : null}
    </DataTableShell>
  );
}

export default async function PurchasesPage(props: PageProps<"/purchases">) {
  const auth = await requirePageAuth();

  if (!hasPermission(auth.user.role, "purchase:read")) {
    return <PurchasesAccessRestricted />;
  }

  const { raw, query, invalid } = parseListQuery(await props.searchParams);

  const result = withReadTransaction((tx) =>
    createRuntimePurchaseService().list(tx, query, auth),
  );
  const bases = listAllBases(auth);
  const equipmentTypes = listAllEquipmentTypes();

  const canCreate = hasPermission(auth.user.role, "purchase:create");
  const filterQuery = filterQueryFor(query, raw);
  const emptyState =
    result.items.length === 0 ? (
      <PurchasesEmptyState
        beyondLastPage={isBeyondLastPage(result)}
        hasFilters={hasActiveFilters(query)}
        noBaseAccess={hasNoBaseAccess(auth)}
        canCreate={canCreate}
        total={result.meta.total}
        firstPageHref={purchasesHref(filterQuery, 1)}
      />
    ) : undefined;

  return (
    <div className="flex flex-col gap-6 md:gap-8">
      <PageHeader
        title="Purchases"
        description={DESCRIPTION}
        actions={
          canCreate ? (
            <Button asChild>
              <Link href="/purchases/new">
                <Plus aria-hidden="true" />
                Record purchase
              </Link>
            </Button>
          ) : undefined
        }
      />

      <PurchaseFilters
        key={[
          query.from,
          query.to,
          query.baseId,
          query.equipmentTypeId,
          query.q,
        ].join("|")}
        bases={bases.map((base) => ({
          id: base.id,
          label: `${base.code} · ${base.name}`,
        }))}
        equipmentTypes={equipmentTypes.map((type) => ({
          id: type.id,
          label: type.name,
        }))}
        initial={{
          from: query.from,
          to: query.to,
          baseId: query.baseId,
          equipmentTypeId: query.equipmentTypeId,
          q: query.q,
        }}
      />

      {invalid ? (
        <p
          role="status"
          className="rounded-md border border-warn/30 bg-warn-soft px-3 py-2 text-xs text-warn"
        >
          Some filters in the address were not valid and were ignored.
        </p>
      ) : null}

      <PurchasesResults
        result={result}
        filterQuery={filterQuery}
        emptyState={emptyState}
      />
    </div>
  );
}
