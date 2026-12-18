"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  describeError,
  errorDetailLines,
  fieldErrorsFrom,
  postJson,
} from "./api-client";
import { FormAlert } from "./form-alert";
import { formatQuantity } from "./format";
import { Textarea } from "./textarea";
import { useIdempotencyKey } from "./use-idempotency";

export interface ReturnItemOption {
  id: string;
  label: string;
  outstanding: number;
  unit: string;
}

type ReturnFormProps = {
  assignmentId: string;
  items: ReturnItemOption[];
};

/**
 * Partial or full return per item (LLD 07 §5.5). Each submission is one
 * idempotent command; the returned quantities are append-only events and the
 * page re-reads the projection from the server after success.
 */
export function ReturnForm({ assignmentId, items }: ReturnFormProps) {
  const router = useRouter();
  const { keyFor, reset: resetKey } = useIdempotencyKey();
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<{
    message: string;
    details: Array<{ label: string; value: string }>;
  } | null>(null);
  const [pending, setPending] = useState(false);
  const [focusAttempt, setFocusAttempt] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (focusAttempt === 0) return;
    formRef.current
      ?.querySelector<HTMLElement>("[aria-invalid='true']")
      ?.focus();
  }, [focusAttempt]);

  function setQuantity(itemId: string, value: string): void {
    setQuantities((current) => ({ ...current, [itemId]: value }));
    setErrors((current) => {
      if (!current[itemId]) return current;
      const next = { ...current };
      delete next[itemId];
      return next;
    });
  }

  function fillOutstanding(): void {
    const next: Record<string, string> = {};
    for (const item of items) next[item.id] = String(item.outstanding);
    setQuantities(next);
    setErrors({});
  }

  /**
   * Server Zod errors are keyed by request path (`items.0.quantity`); the form
   * shows them next to the matching item input.
   */
  function mapServerErrors(
    raw: Record<string, string>,
  ): Record<string, string> {
    const next: Record<string, string> = {};
    for (const [key, message] of Object.entries(raw)) {
      const match = /^items\.(\d+)/.exec(key);
      const item = match ? items[Number(match[1])] : undefined;
      next[item ? item.id : key] = message;
    }
    return next;
  }

  async function handleSubmit(
    event: FormEvent<HTMLFormElement>,
  ): Promise<void> {
    event.preventDefault();
    const nextErrors: Record<string, string> = {};
    const lines: Array<{ assignmentItemId: string; quantity: number }> = [];

    for (const item of items) {
      const raw = (quantities[item.id] ?? "").trim();
      if (raw.length === 0) continue;
      const quantity = Number(raw);
      if (!Number.isInteger(quantity) || quantity < 1) {
        nextErrors[item.id] = "Enter a whole quantity of at least 1.";
        continue;
      }
      if (quantity > item.outstanding) {
        nextErrors[item.id] = `Only ${item.outstanding} outstanding.`;
        continue;
      }
      lines.push({ assignmentItemId: item.id, quantity });
    }

    if (lines.length === 0 && Object.keys(nextErrors).length === 0) {
      nextErrors.items = "Enter a quantity on at least one item.";
    }
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      setFormError(null);
      setFocusAttempt((attempt) => attempt + 1);
      return;
    }

    const payload = {
      ...(notes.trim().length > 0 ? { notes: notes.trim() } : {}),
      items: lines,
    };

    setErrors({});
    setFormError(null);
    setPending(true);
    try {
      const result = await postJson<{ status: string }>(
        `/api/v1/assignments/${encodeURIComponent(assignmentId)}/return`,
        payload,
        keyFor(JSON.stringify(payload)),
      );
      if (result.ok) {
        resetKey();
        setQuantities({});
        setNotes("");
        toast.success("Return recorded.");
        router.refresh();
        return;
      }
      setErrors(mapServerErrors(fieldErrorsFrom(result.error)));
      setFormError({
        message: describeError(result.error),
        details: errorDetailLines(result.error),
      });
      setFocusAttempt((attempt) => attempt + 1);
    } finally {
      setPending(false);
    }
  }

  if (items.length === 0) {
    return (
      <p className="text-sm text-ink-muted">
        Every line is settled. Nothing remains to return.
      </p>
    );
  }

  return (
    <form
      ref={formRef}
      noValidate
      onSubmit={handleSubmit}
      className="space-y-4"
      aria-labelledby="return-form-heading"
    >
      <h3
        id="return-form-heading"
        className="text-title font-semibold text-ink"
      >
        Record a return
      </h3>
      <p className="text-xs text-ink-muted">
        Partial returns are allowed. Each return is an append-only event; the
        outstanding figures update from the server response.
      </p>

      {formError ? (
        <FormAlert message={formError.message} details={formError.details} />
      ) : null}

      <fieldset className="space-y-3">
        <legend className="text-label font-semibold uppercase tracking-[0.06em] text-ink-secondary">
          Items
        </legend>
        {errors.items ? (
          <p className="text-xs font-medium text-danger">{errors.items}</p>
        ) : null}
        <ul className="space-y-3">
          {items.map((item) => {
            const inputId = `return-${item.id}`;
            const error = errors[item.id];
            const errorId = error ? `${inputId}-error` : undefined;
            return (
              <li key={item.id} className="flex items-end gap-3">
                <div className="min-w-0 flex-1">
                  <label
                    htmlFor={inputId}
                    className="block truncate text-sm font-medium text-ink"
                    title={item.label}
                  >
                    {item.label}
                  </label>
                  <p className="text-xs text-ink-muted">
                    Outstanding{" "}
                    <span className="font-mono tabular-nums text-ink-secondary">
                      {formatQuantity(item.outstanding)}
                    </span>{" "}
                    {item.unit}
                  </p>
                  {error ? (
                    <p id={errorId} className="text-xs font-medium text-danger">
                      {error}
                    </p>
                  ) : null}
                </div>
                <Input
                  id={inputId}
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={item.outstanding}
                  step={1}
                  value={quantities[item.id] ?? ""}
                  onChange={(event) => setQuantity(item.id, event.target.value)}
                  aria-invalid={error ? true : undefined}
                  aria-describedby={errorId}
                  className="h-11 w-24 font-mono tabular-nums md:h-9"
                  placeholder="0"
                />
              </li>
            );
          })}
        </ul>
      </fieldset>

      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={fillOutstanding}
          className="min-h-11 md:min-h-9"
        >
          Return all outstanding
        </Button>
      </div>

      <div className="space-y-1.5">
        <label
          htmlFor="return-notes"
          className="text-label font-semibold uppercase tracking-[0.06em] text-ink-secondary"
        >
          Notes
        </label>
        <Textarea
          id="return-notes"
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          rows={3}
          maxLength={500}
          placeholder="Optional. Condition, missing parts, hand-over reference."
          aria-describedby="return-notes-hint"
        />
        <p id="return-notes-hint" className="text-xs text-ink-muted">
          Optional, up to 500 characters.
        </p>
      </div>

      <Button
        type="submit"
        disabled={pending}
        className="min-h-11 w-full md:min-h-9"
      >
        {pending ? "Recording…" : "Record return"}
      </Button>
    </form>
  );
}
