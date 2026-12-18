import { ArrowLeft, LockKeyhole } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { EmptyState } from "@/components/domain/empty-state";
import { PageHeader } from "@/components/domain/page-header";
import { AccessRestricted } from "@/components/transfers/access-restricted";
import { TransferForm } from "@/components/transfers/transfer-form";
import { Button } from "@/components/ui/button";
import { hasPermission } from "@/server/authorization/permissions";
import { requirePageAuth } from "@/server/session";
import {
  listActiveEquipment,
  listScopedBases,
  loadTransferDetail,
} from "../../_lib/data";

export const metadata: Metadata = { title: "Edit transfer" };

export default async function EditTransferPage({
  params,
}: PageProps<"/transfers/[id]/edit">) {
  const ctx = await requirePageAuth();
  if (!hasPermission(ctx.user.role, "transfer:update")) {
    return (
      <AccessRestricted
        title="Edit transfer"
        description="You do not have permission to edit transfers."
      />
    );
  }

  const { id } = await params;
  const transfer = loadTransferDetail(ctx, id);
  if (!transfer) notFound();

  if (!transfer.allowedActions.includes("EDIT")) {
    return (
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-4">
          <Button
            asChild
            variant="ghost"
            size="sm"
            className="-ml-2 self-start text-ink-muted"
          >
            <Link href={`/transfers/${transfer.id}`}>
              <ArrowLeft aria-hidden="true" />
              Transfer
            </Link>
          </Button>
          <PageHeader title="Edit transfer" />
        </div>
        <div className="rounded-xl bg-card p-6 shadow-card">
          <EmptyState
            icon={LockKeyhole}
            title="This transfer can no longer be edited"
            description="Only a draft can be edited, and only from its source base. Its status may have changed since the list was loaded."
            action={
              <Button asChild variant="outline">
                <Link href={`/transfers/${transfer.id}`}>
                  Open the transfer
                </Link>
              </Button>
            }
          />
        </div>
      </div>
    );
  }

  const bases = listScopedBases(ctx);
  const formBases = [...bases];
  for (const ref of [transfer.sourceBase, transfer.destinationBase]) {
    if (!formBases.some((base) => base.id === ref.id)) {
      formBases.push({ id: ref.id, code: ref.code, name: ref.name });
    }
  }
  const equipmentTypes = listActiveEquipment();

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4">
        <Button
          asChild
          variant="ghost"
          size="sm"
          className="-ml-2 self-start text-ink-muted"
        >
          <Link href={`/transfers/${transfer.id}`}>
            <ArrowLeft aria-hidden="true" />
            Transfer
          </Link>
        </Button>
        <PageHeader
          title="Edit draft"
          description="Changing destination or lines replaces the draft's full line set. Dispatch is still a separate step."
        />
      </div>

      <TransferForm
        mode="edit"
        transfer={transfer}
        bases={formBases}
        equipmentTypes={equipmentTypes}
      />
    </div>
  );
}
