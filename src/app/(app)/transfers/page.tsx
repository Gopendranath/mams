import type { Metadata } from "next";
import { ModulePlaceholder } from "@/components/domain/module-placeholder";

export const metadata: Metadata = { title: "Transfers" };

export default function TransfersPage() {
  return (
    <ModulePlaceholder
      title="Transfers"
      description="Dispatch and receipt between bases, with the in-transit gap visible."
    />
  );
}
