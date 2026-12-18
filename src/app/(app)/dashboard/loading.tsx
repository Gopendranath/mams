import { Skeleton } from "@/components/ui/skeleton";

const TILE_SKELETONS = ["one", "two", "three", "four", "five"] as const;

export default function DashboardLoading() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="flex flex-col gap-8 md:gap-10"
    >
      <span className="sr-only">Loading dashboard…</span>
      <div className="space-y-3">
        <Skeleton className="h-10 w-56 max-w-full" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <Skeleton className="h-32 w-full rounded-xl" />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
        {TILE_SKELETONS.map((tile) => (
          <Skeleton key={tile} className="h-36 rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-72 w-full rounded-xl" />
    </div>
  );
}
