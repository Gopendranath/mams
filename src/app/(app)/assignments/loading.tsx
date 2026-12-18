import { Skeleton } from "@/components/ui/skeleton";

const SKELETON_ROWS = ["one", "two", "three", "four", "five", "six"];

function SkeletonTable() {
  return (
    <div className="overflow-hidden rounded-xl bg-card shadow-card">
      <Skeleton className="h-10 w-full rounded-none" />
      {SKELETON_ROWS.map((row) => (
        <Skeleton
          key={row}
          className="h-14 w-full rounded-none border-b border-line"
        />
      ))}
    </div>
  );
}

export default function AssignmentsLoading() {
  return (
    <div className="flex flex-col gap-6 md:gap-8" aria-busy="true">
      <p className="sr-only" role="status">
        Loading assignments…
      </p>
      <div className="space-y-2">
        <Skeleton className="h-9 w-56 max-w-full" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <Skeleton className="h-28 w-full rounded-xl" />
      <SkeletonTable />
    </div>
  );
}
