import type { Metadata } from "next";
import { ModulePlaceholder } from "@/components/domain/module-placeholder";

export const metadata: Metadata = { title: "Purchases" };

export default function PurchasesPage() {
  return (
    <ModulePlaceholder
      title="Purchases"
      description="Stock received into a base from a supplier, recorded against the ledger."
    />
  );
}
