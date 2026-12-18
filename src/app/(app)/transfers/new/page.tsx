import { ArrowLeft, PackageOpen } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/domain/empty-state";
import { PageHeader } from "@/components/domain/page-header";
import { AccessRestricted } from "@/components/transfers/access-restricted";
import { TransferForm } from "@/components/transfers/transfer-form";
import { Button } from "@/components/ui/button";
import { hasPermission } from "@/server/authorization/permissions";
import { requirePageAuth } from "@/server/session";
import { listActiveEquipment, listScopedBases } from "../_lib/data";

export const metadata: Metadata = { title: "New transfer" };

export default async function NewTransferPage() {
  const ctx = await requirePageAuth();
  if (!hasPermission(ctx.user.role, "transfer:create")) {
    return (
      <AccessRestricted
        title="New transfer"
        description="You do not have permission to create transfers."
      />
    );
  }

  const bases = listScopedBases(ctx);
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
          <Link href="/transfers">
            <ArrowLeft aria-hidden="true" />
            Transfers
          </Link>
        </Button>
        <PageHeader
          title="New transfer"
          description="Draft a movement between bases. Nothing leaves a base until you dispatch it."
        />
      </div>

      {bases.length === 0 ? (
        <div className="rounded-xl bg-card p-6 shadow-card">
          <EmptyState
            icon={PackageOpen}
            title="No bases assigned"
            description="You need access to at least one base before you can create a transfer. Ask an Admin to grant base access."
            action={
              <Button asChild variant="outline">
                <Link href="/transfers">Back to transfers</Link>
              </Button>
            }
          />
        </div>
      ) : equipmentTypes.length === 0 ? (
        <div className="rounded-xl bg-card p-6 shadow-card">
          <EmptyState
            icon={PackageOpen}
            title="No equipment types yet"
            description="The equipment catalog is empty or inactive. An Admin adds equipment types before stock can move."
            action={
              <Button asChild variant="outline">
                <Link href="/transfers">Back to transfers</Link>
              </Button>
            }
          />
        </div>
      ) : (
        <TransferForm
          mode="create"
          bases={bases}
          equipmentTypes={equipmentTypes}
        />
      )}
    </div>
  );
}
