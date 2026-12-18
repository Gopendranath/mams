import type { Metadata } from "next";
import { ModulePlaceholder } from "@/components/domain/module-placeholder";

export const metadata: Metadata = { title: "Users" };

export default function UsersPage() {
  return (
    <ModulePlaceholder
      title="Users"
      description="Accounts, roles and base access."
      note="Role and access changes are Admin-only and audited. They will appear here once the Users module ships."
    />
  );
}
