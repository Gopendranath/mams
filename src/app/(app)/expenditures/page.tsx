import type { Metadata } from "next";
import { ModulePlaceholder } from "@/components/domain/module-placeholder";

export const metadata: Metadata = { title: "Expenditures" };

export default function ExpendituresPage() {
  return (
    <ModulePlaceholder
      title="Expenditures"
      description="Stock consumed or written off, with the reason recorded."
    />
  );
}
