import type { Metadata } from "next";
import { ModulePlaceholder } from "@/components/domain/module-placeholder";

export const metadata: Metadata = { title: "Inventory" };

export default function InventoryPage() {
  return (
    <ModulePlaceholder
      title="Inventory"
      description="On-hand, assigned and available stock by base and equipment."
    />
  );
}
