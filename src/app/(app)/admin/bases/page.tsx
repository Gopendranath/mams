import type { Metadata } from "next";
import { ModulePlaceholder } from "@/components/domain/module-placeholder";

export const metadata: Metadata = { title: "Bases" };

export default function BasesPage() {
  return (
    <ModulePlaceholder
      title="Bases"
      description="Bases and the stock they hold."
      note="Base scope is assigned by an Admin. It will appear here once the Bases module ships."
    />
  );
}
