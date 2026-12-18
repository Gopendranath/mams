import { ShieldX } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/domain/empty-state";
import { Button } from "@/components/ui/button";

type AccessRestrictedProps = {
  title: string;
  description: string;
};

/**
 * Page-level 403 state. The API remains the authority; this only explains
 * the missing access without pretending the route does not exist.
 */
export function AccessRestricted({
  title,
  description,
}: AccessRestrictedProps) {
  return (
    <div className="rounded-xl bg-card p-6 shadow-card">
      <EmptyState
        icon={ShieldX}
        title={title}
        description={description}
        action={
          <Button asChild variant="outline">
            <Link href="/dashboard">Back to overview</Link>
          </Button>
        }
      />
    </div>
  );
}
