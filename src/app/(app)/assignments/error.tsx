"use client";

import { AllocationsError } from "@/components/allocations/allocations-error";

export default function AssignmentsError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <AllocationsError
      title="Assignments could not be loaded"
      reset={reset}
      backHref="/assignments"
      backLabel="Back to assignments"
    />
  );
}
