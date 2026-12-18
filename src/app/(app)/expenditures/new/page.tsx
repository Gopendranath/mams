import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ExpenditureForm } from "@/components/allocations/expenditure-form";
import { todayBusinessDate } from "@/components/allocations/format";
import {
  loadBaseOptions,
  loadEquipmentOptions,
} from "@/components/allocations/server-data";
import { EmptyState } from "@/components/domain/empty-state";
import { PageHeader } from "@/components/domain/page-header";
import { Button } from "@/components/ui/button";
import { hasPermission } from "@/server/authorization/permissions";
import { requirePageAuth } from "@/server/session";

export const metadata: Metadata = { title: "Record expenditure" };

export default async function NewExpenditurePage() {
  const ctx = await requirePageAuth();
  const canCreate = hasPermission(ctx.user.role, "expenditure:create");

  const header = (
    <PageHeader
      title="Record expenditure"
      description="Remove stock from the ledger with a reason. This document is terminal."
      actions={
        <Button asChild variant="outline" className="min-h-11 md:min-h-9">
          <Link href="/expenditures">
            <ArrowLeft aria-hidden="true" />
            All expenditures
          </Link>
        </Button>
      }
    />
  );

  if (!canCreate) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <div className="rounded-xl bg-card p-6 shadow-card">
          <EmptyState
            headingLevel={2}
            title="Not permitted"
            description="Only an Admin or Base Commander can record an expenditure. You can still read the expenditure ledger."
            action={
              <Button asChild variant="outline">
                <Link href="/expenditures">Back to expenditures</Link>
              </Button>
            }
          />
        </div>
      </div>
    );
  }

  const bases = loadBaseOptions(ctx, { activeOnly: true });
  const equipment = loadEquipmentOptions({ activeOnly: true });

  return (
    <div className="flex flex-col gap-6">
      {header}
      {bases.length === 0 ? (
        <div className="rounded-xl bg-card p-6 shadow-card">
          <EmptyState
            headingLevel={2}
            title="No active base available"
            description="Expenditures happen at a base. An Admin must create or activate a base, and grant you access to it."
            action={
              <Button asChild variant="outline">
                <Link href="/expenditures">Back to expenditures</Link>
              </Button>
            }
          />
        </div>
      ) : equipment.length === 0 ? (
        <div className="rounded-xl bg-card p-6 shadow-card">
          <EmptyState
            headingLevel={2}
            title="No equipment in the catalog"
            description="Add an equipment type before recording an expenditure. The catalog is managed under Admin, Equipment."
            action={
              <Button asChild variant="outline">
                <Link href="/admin/equipment">Open equipment catalog</Link>
              </Button>
            }
          />
        </div>
      ) : (
        <div className="max-w-3xl">
          <ExpenditureForm
            bases={bases}
            equipment={equipment}
            today={todayBusinessDate()}
          />
        </div>
      )}
    </div>
  );
}
