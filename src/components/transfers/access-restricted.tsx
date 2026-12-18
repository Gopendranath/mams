import { Lock } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/domain/empty-state";
import { PageHeader } from "@/components/domain/page-header";
import { Button } from "@/components/ui/button";

type AccessRestrictedProps = {
  title?: string;
  description?: string;
};

/**
 * Permission-aware rendering (never a control): the API still rejects the
 * request, this only explains the situation instead of showing a broken page.
 */
export function AccessRestricted({
  title = "Transfers",
  description = "You do not have access to transfers. Ask an Admin if you need it.",
}: AccessRestrictedProps) {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={title} description={description} />
      <div className="rounded-xl bg-card p-6 shadow-card">
        <EmptyState
          icon={Lock}
          title="Access restricted"
          description="This module is limited to signed-in users with the transfer permission for at least one base."
          action={
            <Button asChild variant="outline">
              <Link href="/dashboard">Back to overview</Link>
            </Button>
          }
        />
      </div>
    </div>
  );
}
