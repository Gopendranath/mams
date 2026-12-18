import { Skeleton } from "@/components/ui/skeleton";

const SKELETON_ROWS = ["row-1", "row-2", "row-3", "row-4"] as const;

export default function PurchasesLoading() {
  return (
    <div className="flex flex-col gap-6 md:gap-8" aria-busy="true">
      <div className="space-y-2">
        <Skeleton className="h-9 w-52" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      <Skeleton className="h-24 w-full rounded-xl md:h-16" />
      <div className="overflow-hidden rounded-xl bg-card shadow-card">
        <Skeleton className="h-10 w-full rounded-none" />
        {SKELETON_ROWS.map((row) => (
          <Skeleton
            key={row}
            className="h-12 w-full rounded-none border-b border-line last:border-0"
          />
        ))}
      </div>
      <span className="sr-only">Loading purchases…</span>
    </div>
  );
}
