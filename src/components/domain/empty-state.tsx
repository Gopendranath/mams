import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

type EmptyStateProps = {
  icon?: LucideIcon;
  title: string;
  description: string;
  action?: ReactNode;
  headingLevel?: 2 | 3;
  className?: string;
};

/**
 * A plain explanation and one next step. No surface of its own: the caller
 * decides whether it sits in a table shell, a page panel or bare content.
 */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  headingLevel = 2,
  className,
}: EmptyStateProps) {
  const Heading = headingLevel === 2 ? "h2" : "h3";

  return (
    <div
      className={cn(
        "flex flex-col items-center gap-4 px-4 py-10 text-center",
        className,
      )}
    >
      {Icon ? (
        <span className="grid size-10 place-items-center rounded-md bg-field-soft text-field-deep">
          <Icon className="size-5" aria-hidden="true" />
        </span>
      ) : null}
      <div className="max-w-md space-y-1.5">
        <Heading className="font-heading text-headline text-ink">
          {title}
        </Heading>
        <p className="text-body text-ink-muted">{description}</p>
      </div>
      {action ? (
        <div className="flex flex-wrap items-center justify-center gap-2">
          {action}
        </div>
      ) : null}
    </div>
  );
}
