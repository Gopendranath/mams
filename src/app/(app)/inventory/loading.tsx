import { Skeleton } from "@/components/ui/skeleton";

const ROW_SKELETONS = ["one", "two", "three", "four", "five", "six"] as const;

export default function InventoryLoading() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="flex flex-col gap-8"
    >
      <span className="sr-only">Loading inventory…</span>
      <div className="space-y-3">
        <Skeleton className="h-10 w-52 max-w-full" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <Skeleton className="h-28 w-full rounded-xl" />
      <div className="overflow-hidden rounded-xl bg-card shadow-card">
        <div className="border-b border-line bg-surface-sunken px-4 py-3">
          <Skeleton className="h-4 w-full max-w-lg" />
        </div>
        {ROW_SKELETONS.map((row) => (
          <div
            key={row}
            className="flex items-center gap-4 border-b border-line px-4 py-4 last:border-b-0"
          >
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-4 w-32" />
            <Skeleton className="ml-auto h-4 w-16" />
            <Skeleton className="h-4 w-16" />
            <Skeleton className="h-4 w-16" />
          </div>
        ))}
      </div>
    </div>
  );
}
