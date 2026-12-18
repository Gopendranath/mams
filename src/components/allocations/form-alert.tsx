import { AlertTriangle } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

type FormAlertProps = {
  title?: string;
  message: string;
  details?: Array<{ label: string; value: string }>;
};

/** One form-level error region; fields keep their own inline messages. */
export function FormAlert({
  title = "The request could not be completed",
  message,
  details,
}: FormAlertProps) {
  return (
    <Alert variant="destructive" className="border-danger/30 bg-danger-soft">
      <AlertTriangle aria-hidden="true" />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription>
        <p>{message}</p>
        {details && details.length > 0 ? (
          <dl className="mt-2 grid gap-1 text-xs">
            {details.map((detail) => (
              <div
                key={detail.label}
                className="flex items-baseline justify-between gap-4"
              >
                <dt className="font-semibold uppercase tracking-[0.06em]">
                  {detail.label}
                </dt>
                <dd className="text-right font-mono tabular-nums">
                  {detail.value}
                </dd>
              </div>
            ))}
          </dl>
        ) : null}
      </AlertDescription>
    </Alert>
  );
}
