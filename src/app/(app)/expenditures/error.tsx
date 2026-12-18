"use client";

import { AllocationsError } from "@/components/allocations/allocations-error";

export default function ExpendituresError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <AllocationsError
      title="Expenditures could not be loaded"
      reset={reset}
      backHref="/expenditures"
      backLabel="Back to expenditures"
    />
  );
}
