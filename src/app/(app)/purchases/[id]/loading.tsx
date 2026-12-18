import { Skeleton } from "@/components/ui/skeleton";

const SKELETON_ROWS = ["row-1", "row-2", "row-3", "row-4"] as const;

export default function PurchaseDetailLoading() {
  return (
    <div className="flex flex-col gap-6 md:gap-8" aria-busy="true">
      <Skeleton className="h-8 w-28" />
      <div className="space-y-2">
        <Skeleton className="h-9 w-64 max-w-full" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="overflow-hidden rounded-xl bg-card shadow-card">
          <Skeleton className="h-12 w-full rounded-none" />
          {SKELETON_ROWS.map((row) => (
            <Skeleton
              key={row}
              className="h-14 w-full rounded-none border-b border-line last:border-0"
            />
          ))}
        </div>
        <div className="flex flex-col gap-6">
          <Skeleton className="h-64 w-full rounded-xl" />
          <Skeleton className="h-48 w-full rounded-xl" />
        </div>
      </div>
      <span className="sr-only">Loading the purchase…</span>
    </div>
  );
}
