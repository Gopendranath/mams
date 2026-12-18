import type { Metadata } from "next";
import { ModulePlaceholder } from "@/components/domain/module-placeholder";

export const metadata: Metadata = { title: "Equipment" };

export default function EquipmentPage() {
  return (
    <ModulePlaceholder
      title="Equipment"
      description="The equipment catalogue shared by every base."
      note="Equipment types and units will appear here once the Equipment module ships."
    />
  );
}
