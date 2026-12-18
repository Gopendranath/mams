import { Inbox } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { EmptyState } from "./empty-state";
import { PageHeader } from "./page-header";

type ModulePlaceholderProps = {
  title: string;
  description: string;
  note?: string;
};

/**
 * Honest placeholder for a module that has a route and a nav entry but no
 * domain implementation yet.
 */
export function ModulePlaceholder({
  title,
  description,
  note,
}: ModulePlaceholderProps) {
  return (
    <div className="flex flex-col gap-8">
      <PageHeader title={title} description={description} />
      <div className="rounded-xl bg-card p-6 shadow-card">
        <EmptyState
          icon={Inbox}
          title={`${title} is being wired`}
          description={
            note ??
            "This module follows its LLD. Records will appear here once it ships."
          }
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
