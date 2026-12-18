import type { Metadata } from "next";
import { ModulePlaceholder } from "@/components/domain/module-placeholder";

export const metadata: Metadata = { title: "Assignments" };

export default function AssignmentsPage() {
  return (
    <ModulePlaceholder
      title="Assignments"
      description="Kit and equipment issued to personnel, and its return."
    />
  );
}
