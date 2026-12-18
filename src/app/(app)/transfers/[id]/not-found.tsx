import { FileQuestion } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/domain/empty-state";
import { Button } from "@/components/ui/button";

/**
 * Deliberately indistinguishable from out-of-scope: the server answers 404
 * for both so existence is never leaked.
 */
export default function TransferNotFound() {
  return (
    <div className="rounded-xl bg-card p-6 shadow-card">
      <EmptyState
        icon={FileQuestion}
        title="Transfer not found"
        description="This transfer does not exist, or it is outside the bases you can access."
        action={
          <Button asChild variant="outline">
            <Link href="/transfers">Back to transfers</Link>
          </Button>
        }
      />
    </div>
  );
}
