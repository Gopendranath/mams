import { ArrowLeft, Lock } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/domain/empty-state";
import { PageHeader } from "@/components/domain/page-header";
import { PurchaseForm } from "@/components/purchases/purchase-form";
import { Button } from "@/components/ui/button";
import { hasPermission } from "@/server/authorization/permissions";
import { requirePageAuth } from "@/server/session";
import { listAllBases, listAllEquipmentTypes } from "../data";

export const metadata: Metadata = { title: "Record purchase" };

export default async function NewPurchasePage() {
  const auth = await requirePageAuth();

  if (!hasPermission(auth.user.role, "purchase:create")) {
    return (
      <div className="flex flex-col gap-8">
        <PageHeader
          title="Record purchase"
          description="Post received stock into a base's ledger."
        />
        <div className="rounded-xl bg-card p-6 shadow-card">
          <EmptyState
            icon={Lock}
            title="You cannot record purchases"
            description="Your role does not include the purchase:create permission. Ask an Admin if that changes."
            action={
              <Button asChild variant="outline">
                <Link href="/purchases">Back to purchases</Link>
              </Button>
            }
          />
        </div>
      </div>
    );
  }

  const bases = listAllBases(auth).filter((base) => base.isActive);
  const equipmentTypes = listAllEquipmentTypes().filter(
    (type) => type.isActive,
  );
  const today = new Date().toISOString().slice(0, 10);

  return (
    <div className="mx-auto flex w-full max-w-[760px] flex-col gap-6">
      <div>
        <Button asChild variant="ghost" size="sm" className="-ml-2 h-9">
          <Link href="/purchases">
            <ArrowLeft aria-hidden="true" />
            Purchases
          </Link>
        </Button>
      </div>

      <PageHeader
        title="Record purchase"
        description="Post received stock into a base's ledger. Lines are unique per equipment type."
      />

      <PurchaseForm
        bases={bases}
        equipmentTypes={equipmentTypes}
        today={today}
      />
    </div>
  );
}
