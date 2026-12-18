import { ArrowLeft, SearchX } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/domain/empty-state";
import { PageHeader } from "@/components/domain/page-header";
import { Button } from "@/components/ui/button";

export default function PurchaseNotFound() {
  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title="Purchase not found"
        description="This purchase does not exist or belongs to a base outside your access."
      />
      <div className="rounded-xl bg-card p-6 shadow-card">
        <EmptyState
          icon={SearchX}
          title="Nothing to show"
          description="Check the link, or open the purchases list to find the document again."
          action={
            <Button asChild variant="outline">
              <Link href="/purchases">
                <ArrowLeft aria-hidden="true" />
                Back to purchases
              </Link>
            </Button>
          }
        />
      </div>
    </div>
  );
}
