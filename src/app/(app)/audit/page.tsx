import type { Metadata } from "next";
import { ModulePlaceholder } from "@/components/domain/module-placeholder";

export const metadata: Metadata = { title: "Audit" };

export default function AuditPage() {
  return (
    <ModulePlaceholder
      title="Audit"
      description="Every ledger movement with its actor, timestamp and reference."
      note="The audit log is append-only. Entries will appear here once the Audit module ships."
    />
  );
}
