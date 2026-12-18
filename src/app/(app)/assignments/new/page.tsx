import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { AssignmentForm } from "@/components/allocations/assignment-form";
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

export const metadata: Metadata = { title: "Assign equipment" };

export default async function NewAssignmentPage() {
  const ctx = await requirePageAuth();
  const canCreate = hasPermission(ctx.user.role, "assignment:create");

  const header = (
    <PageHeader
      title="Assign equipment"
      description="Issue kit to a person and record it against their service number."
      actions={
        <Button asChild variant="outline" className="min-h-11 md:min-h-9">
          <Link href="/assignments">
            <ArrowLeft aria-hidden="true" />
            All assignments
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
            description="Only an Admin or Base Commander can assign equipment. You can still read assignments and their return history."
            action={
              <Button asChild variant="outline">
                <Link href="/assignments">Back to assignments</Link>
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
            description="Assignments happen at a base. An Admin must create or activate a base, and grant you access to it."
            action={
              <Button asChild variant="outline">
                <Link href="/assignments">Back to assignments</Link>
              </Button>
            }
          />
        </div>
      ) : equipment.length === 0 ? (
        <div className="rounded-xl bg-card p-6 shadow-card">
          <EmptyState
            headingLevel={2}
            title="No equipment in the catalog"
            description="Add an equipment type before assigning anything. The catalog is managed under Admin, Equipment."
            action={
              <Button asChild variant="outline">
                <Link href="/admin/equipment">Open equipment catalog</Link>
              </Button>
            }
          />
        </div>
      ) : (
        <div className="max-w-3xl">
          <AssignmentForm
            bases={bases}
            equipment={equipment}
            today={todayBusinessDate()}
          />
        </div>
      )}
    </div>
  );
}
