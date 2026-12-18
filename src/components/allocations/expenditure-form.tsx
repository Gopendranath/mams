"use client";

import { Plus, RotateCcw, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  describeError,
  errorDetailLines,
  fieldErrorsFrom,
  postJson,
} from "./api-client";
import { Field } from "./field";
import { FormAlert } from "./form-alert";
import { formatBusinessDate, formatQuantity } from "./format";
import { Textarea } from "./textarea";
import type {
  AssignmentSourceItem,
  BaseOption,
  EquipmentOption,
} from "./types";
import { useAssignmentSources } from "./use-assignment-sources";
import { useBalances } from "./use-balances";
import { useIdempotencyKey } from "./use-idempotency";

type ExpenditureFormProps = {
  bases: BaseOption[];
  equipment: EquipmentOption[];
  today: string;
};

interface LineState {
  uid: number;
  equipmentTypeId: string;
  quantity: string;
  assetId: string;
  assignmentItemId: string;
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const ASSET_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Record expenditure (LLD 07 §5.6). One edit step, one explicit review step
 * that restates every quantity, then one idempotent REST command. The
 * document is terminal, so the review is the confirmation, not a toast.
 */
export function ExpenditureForm({
  bases,
  equipment,
  today,
}: ExpenditureFormProps) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const nextLineUid = useRef(1);
  const { keyFor, reset: resetKey } = useIdempotencyKey();
  const lineIdPrefix = useId();

  const [baseId, setBaseId] = useState(
    bases.length === 1 ? (bases[0]?.id ?? "") : "",
  );
  const [expendedAt, setExpendedAt] = useState(today);
  const [reason, setReason] = useState("");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<LineState[]>([
    {
      uid: 0,
      equipmentTypeId: "",
      quantity: "",
      assetId: "",
      assignmentItemId: "",
    },
  ]);
  const [step, setStep] = useState<"edit" | "review">("edit");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<{
    message: string;
    details: Array<{ label: string; value: string }>;
  } | null>(null);
  const [pending, setPending] = useState(false);
  const [focusAttempt, setFocusAttempt] = useState(0);

  const balances = useBalances(baseId || null);
  const sources = useAssignmentSources(baseId || null);
  const equipmentById = new Map(equipment.map((type) => [type.id, type]));

  useEffect(() => {
    if (focusAttempt === 0) return;
    formRef.current
      ?.querySelector<HTMLElement>("[aria-invalid='true']")
      ?.focus();
  }, [focusAttempt]);

  function equipmentName(id: string): string {
    return equipmentById.get(id)?.name ?? id;
  }

  function clearErrors(prefix: string): void {
    setErrors((current) => {
      const next: Record<string, string> = {};
      for (const [key, value] of Object.entries(current)) {
        if (!key.startsWith(prefix)) next[key] = value;
      }
      return next;
    });
  }

  function updateLine(uid: number, patch: Partial<LineState>): void {
    setLines((current) =>
      current.map((line) => (line.uid === uid ? { ...line, ...patch } : line)),
    );
  }

  function changeBase(next: string): void {
    setBaseId(next);
    setLines((current) =>
      current.map((line) => {
        const type = equipmentById.get(line.equipmentTypeId);
        return {
          ...line,
          assignmentItemId: "",
          assetId: "",
          quantity: type?.trackingMode === "SERIALIZED" ? "1" : "",
        };
      }),
    );
    clearErrors("");
  }

  function addLine(): void {
    nextLineUid.current += 1;
    setLines((current) => [
      ...current,
      {
        uid: nextLineUid.current,
        equipmentTypeId: "",
        quantity: "",
        assetId: "",
        assignmentItemId: "",
      },
    ]);
    setErrors({});
  }

  function removeLine(uid: number): void {
    setLines((current) => current.filter((line) => line.uid !== uid));
    setErrors({});
  }

  function sourceFor(line: LineState): AssignmentSourceItem | undefined {
    return sources.items.find(
      (item) => item.assignmentItemId === line.assignmentItemId,
    );
  }

  function selectSource(uid: number, assignmentItemId: string): void {
    if (!assignmentItemId) {
      updateLine(uid, { assignmentItemId: "" });
      return;
    }
    const item = sources.items.find(
      (source) => source.assignmentItemId === assignmentItemId,
    );
    if (!item) {
      updateLine(uid, { assignmentItemId: "" });
      return;
    }
    const trackingMode = equipmentById.get(item.equipmentTypeId)?.trackingMode;
    updateLine(uid, {
      assignmentItemId,
      equipmentTypeId: item.equipmentTypeId,
      quantity: trackingMode === "SERIALIZED" ? "1" : "",
      assetId: "",
    });
  }

  function validate():
    | { ok: true; payload: Record<string, unknown> }
    | { ok: false; errors: Record<string, string> } {
    const nextErrors: Record<string, string> = {};
    if (!baseId) nextErrors.baseId = "Choose a base.";
    if (!DATE_PATTERN.test(expendedAt)) {
      nextErrors.expendedAt = "Choose a date.";
    } else if (expendedAt > today) {
      nextErrors.expendedAt = "The date cannot be in the future.";
    }
    if (reason.trim().length === 0) {
      nextErrors.reason = "Enter a reason for the expenditure.";
    } else if (reason.trim().length > 500) {
      nextErrors.reason = "Keep the reason under 500 characters.";
    }
    if (notes.length > 1000) {
      nextErrors.notes = "Keep notes under 1000 characters.";
    }
    if (lines.length === 0) nextErrors.items = "Add at least one line.";

    const seenAssignmentItems = new Map<string, number>();
    const seenAvailableTypes = new Map<string, number>();
    const items: Array<Record<string, unknown>> = [];

    lines.forEach((line, index) => {
      const type = equipmentById.get(line.equipmentTypeId);
      if (!type) {
        nextErrors[`items.${index}.equipmentTypeId`] = "Choose equipment.";
        return;
      }

      const quantity = Number(line.quantity);
      if (!Number.isInteger(quantity) || quantity < 1) {
        nextErrors[`items.${index}.quantity`] =
          "Enter a whole quantity of at least 1.";
        return;
      }
      if (quantity > 1_000_000) {
        nextErrors[`items.${index}.quantity`] =
          "Quantity is capped at 1,000,000.";
        return;
      }

      if (line.assignmentItemId) {
        const source = sourceFor(line);
        if (!source) {
          nextErrors[`items.${index}.assignmentItemId`] =
            "This assignment line is no longer available. Pick another source.";
          return;
        }
        if (quantity > source.outstandingQty) {
          nextErrors[`items.${index}.quantity`] =
            `Only ${source.outstandingQty} outstanding on this assignment line.`;
          return;
        }
        if (type.trackingMode === "SERIALIZED" && quantity !== 1) {
          nextErrors[`items.${index}.quantity`] =
            "Serialized items expend exactly one asset.";
          return;
        }
        const previous = seenAssignmentItems.get(line.assignmentItemId);
        if (previous !== undefined) {
          nextErrors[`items.${index}.assignmentItemId`] =
            `Already used on line ${previous + 1}.`;
          return;
        }
        seenAssignmentItems.set(line.assignmentItemId, index);
        items.push({
          equipmentTypeId: type.id,
          quantity,
          assignmentItemId: line.assignmentItemId,
        });
        return;
      }

      if (type.trackingMode === "SERIALIZED") {
        const assetId = line.assetId.trim();
        if (!ASSET_ID_PATTERN.test(assetId)) {
          nextErrors[`items.${index}.assetId`] =
            "Enter the asset ID of the in-stock asset.";
          return;
        }
        if (quantity !== 1) {
          nextErrors[`items.${index}.quantity`] =
            "Serialized items expend exactly one asset.";
          return;
        }
        items.push({
          equipmentTypeId: type.id,
          quantity: 1,
          assetId,
        });
        return;
      }

      const previous = seenAvailableTypes.get(type.id);
      if (previous !== undefined) {
        nextErrors[`items.${index}.equipmentTypeId`] =
          `Available stock of this type is already on line ${previous + 1}.`;
        return;
      }
      seenAvailableTypes.set(type.id, index);
      items.push({ equipmentTypeId: type.id, quantity });
    });

    if (Object.keys(nextErrors).length > 0) {
      return { ok: false, errors: nextErrors };
    }

    return {
      ok: true,
      payload: {
        baseId,
        expendedAt,
        reason: reason.trim(),
        ...(notes.trim().length > 0 ? { notes: notes.trim() } : {}),
        items,
      },
    };
  }

  function handleReview(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const validation = validate();
    if (!validation.ok) {
      setErrors(validation.errors);
      setFormError(null);
      setFocusAttempt((attempt) => attempt + 1);
      return;
    }
    setErrors({});
    setFormError(null);
    setStep("review");
    requestAnimationFrame(() => {
      document.getElementById("expenditure-review-heading")?.focus();
    });
  }

  async function handleConfirm(): Promise<void> {
    const validation = validate();
    if (!validation.ok) {
      setErrors(validation.errors);
      setStep("edit");
      setFocusAttempt((attempt) => attempt + 1);
      return;
    }
    setPending(true);
    setFormError(null);
    try {
      const fingerprint = JSON.stringify(validation.payload);
      const result = await postJson<{ id: string }>(
        "/api/v1/expenditures",
        validation.payload,
        keyFor(fingerprint),
      );
      if (result.ok) {
        resetKey();
        toast.success("Expenditure recorded.");
        router.push("/expenditures");
        router.refresh();
        return;
      }
      setErrors(fieldErrorsFrom(result.error));
      setFormError({
        message: describeError(result.error),
        details: errorDetailLines(result.error),
      });
      setFocusAttempt((attempt) => attempt + 1);
    } finally {
      setPending(false);
    }
  }

  const groupedSources = (() => {
    const groups = new Map<
      string,
      { id: string; label: string; items: AssignmentSourceItem[] }
    >();
    for (const item of sources.items) {
      const group = groups.get(item.assignmentId) ?? {
        id: item.assignmentId,
        label: `${item.assigneeName} · ${item.serviceNumber}`,
        items: [],
      };
      group.items.push(item);
      groups.set(item.assignmentId, group);
    }
    return [...groups.values()];
  })();

  const totalQuantity = lines.reduce(
    (sum, line) => sum + (Number(line.quantity) || 0),
    0,
  );

  if (step === "review") {
    const baseName = bases.find((base) => base.id === baseId)?.name ?? baseId;
    return (
      <div className="space-y-4">
        {formError ? (
          <FormAlert message={formError.message} details={formError.details} />
        ) : null}
        <section
          aria-labelledby="expenditure-review-heading"
          className="space-y-4 rounded-xl bg-card p-4 shadow-card md:p-6"
        >
          <h2
            id="expenditure-review-heading"
            tabIndex={-1}
            className="text-title font-semibold text-ink focus:outline-none"
          >
            Review expenditure
          </h2>
          <p className="rounded-md border border-warn/40 bg-warn-soft px-3 py-2 text-sm text-ink">
            This document is terminal. Recording it permanently removes the
            stock and cannot be edited or undone.
          </p>

          <dl className="grid gap-2 rounded-md border border-line bg-surface-sunken/60 p-3 text-sm sm:grid-cols-2">
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-label font-semibold uppercase text-ink-muted">
                Base
              </dt>
              <dd className="text-right text-ink">{baseName}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-label font-semibold uppercase text-ink-muted">
                Date
              </dt>
              <dd className="text-right font-mono tabular-nums text-ink">
                {formatBusinessDate(expendedAt)}
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-3 sm:col-span-2">
              <dt className="text-label font-semibold uppercase text-ink-muted">
                Reason
              </dt>
              <dd className="text-right text-ink">{reason.trim()}</dd>
            </div>
            {notes.trim() ? (
              <div className="flex items-baseline justify-between gap-3 sm:col-span-2">
                <dt className="text-label font-semibold uppercase text-ink-muted">
                  Notes
                </dt>
                <dd className="text-right text-ink">{notes.trim()}</dd>
              </div>
            ) : null}
            <div className="flex items-baseline justify-between gap-3 sm:col-span-2">
              <dt className="text-label font-semibold uppercase text-ink-muted">
                Total quantity
              </dt>
              <dd className="text-right font-mono text-title tabular-nums text-ink">
                {formatQuantity(totalQuantity)}
              </dd>
            </div>
          </dl>

          <div>
            <h3 className="mb-2 text-label font-semibold uppercase tracking-[0.06em] text-ink-secondary">
              Lines
            </h3>
            <ul className="divide-y divide-line rounded-md border border-line">
              {lines.map((line) => {
                const type = equipmentById.get(line.equipmentTypeId);
                const source = sourceFor(line);
                return (
                  <li
                    key={line.uid}
                    className="flex items-baseline justify-between gap-3 px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-ink">
                        {equipmentName(line.equipmentTypeId)}
                      </p>
                      <p className="text-xs text-ink-muted">
                        {source
                          ? `From assignment · ${source.assigneeName} (${source.serviceNumber})`
                          : "From available stock"}
                        {line.assetId.trim()
                          ? ` · asset ${line.assetId.trim()}`
                          : ""}
                      </p>
                    </div>
                    <p className="shrink-0 font-mono text-sm tabular-nums text-ink">
                      {formatQuantity(Number(line.quantity) || 0)}{" "}
                      {type?.trackingMode === "SERIALIZED"
                        ? "unit"
                        : (type?.unitOfMeasure ?? "")}
                    </p>
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setStep("edit")}
              disabled={pending}
              className="min-h-11 md:min-h-9"
            >
              Back to edit
            </Button>
            <Button
              type="button"
              onClick={handleConfirm}
              disabled={pending}
              className="min-h-11 min-w-44 md:min-h-9"
            >
              {pending ? "Recording…" : "Record expenditure"}
            </Button>
          </div>
        </section>
      </div>
    );
  }

  return (
    <form
      ref={formRef}
      noValidate
      onSubmit={handleReview}
      className="flex flex-col gap-6"
      aria-labelledby="expenditure-form-title"
    >
      <h2 id="expenditure-form-title" className="sr-only">
        Record expenditure
      </h2>

      {formError ? (
        <FormAlert message={formError.message} details={formError.details} />
      ) : null}

      <section
        aria-labelledby="expenditure-document-heading"
        className="space-y-4 rounded-xl bg-card p-4 shadow-card md:p-6"
      >
        <h2
          id="expenditure-document-heading"
          className="text-title font-semibold text-ink"
        >
          Document
        </h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            id="expenditure-base"
            label="Base"
            required
            error={errors.baseId}
          >
            {(field) => (
              <Select value={baseId} onValueChange={changeBase}>
                <SelectTrigger
                  id={field.id}
                  aria-invalid={field["aria-invalid"]}
                  aria-describedby={field["aria-describedby"]}
                  className="h-11 w-full md:h-9"
                >
                  <SelectValue placeholder="Choose a base" />
                </SelectTrigger>
                <SelectContent>
                  {bases.map((base) => (
                    <SelectItem key={base.id} value={base.id}>
                      {base.name} ({base.code})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </Field>
          <Field
            id="expenditure-date"
            label="Expended on"
            required
            hint="The business date of the consumption. Not in the future."
            error={errors.expendedAt}
          >
            {(field) => (
              <Input
                {...field}
                type="date"
                value={expendedAt}
                max={today}
                onChange={(event) => {
                  setExpendedAt(event.target.value);
                  clearErrors("expendedAt");
                }}
                className="h-11 md:h-9"
              />
            )}
          </Field>
          <Field
            id="expenditure-reason"
            label="Reason"
            required
            hint="Why the stock left the ledger. Up to 500 characters."
            error={errors.reason}
          >
            {(field) => (
              <Input
                {...field}
                value={reason}
                onChange={(event) => {
                  setReason(event.target.value);
                  clearErrors("reason");
                }}
                maxLength={500}
                placeholder="Damaged beyond repair, expired, lost in transit…"
                className="h-11 md:h-9"
              />
            )}
          </Field>
          <Field
            id="expenditure-notes"
            label="Notes"
            hint="Optional, up to 1000 characters."
            error={errors.notes}
          >
            {(field) => (
              <Textarea
                {...field}
                value={notes}
                onChange={(event) => {
                  setNotes(event.target.value);
                  clearErrors("notes");
                }}
                rows={2}
                maxLength={1000}
              />
            )}
          </Field>
        </div>
      </section>

      <section
        aria-labelledby="expenditure-lines-heading"
        className="space-y-4 rounded-xl bg-card p-4 shadow-card md:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2
              id="expenditure-lines-heading"
              className="text-title font-semibold text-ink"
            >
              Lines
            </h2>
            <p className="text-xs text-ink-muted">
              Choose available stock or an outstanding assignment line. One
              asset per serialized line.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={addLine}
            className="min-h-11 md:min-h-9"
          >
            <Plus aria-hidden="true" />
            Add line
          </Button>
        </div>

        {errors.items ? (
          <p className="text-xs font-medium text-danger">{errors.items}</p>
        ) : null}

        <ol className="space-y-4">
          {lines.map((line, index) => {
            const type = equipmentById.get(line.equipmentTypeId);
            const source = sourceFor(line);
            const balance = line.equipmentTypeId
              ? balances.byEquipmentType[line.equipmentTypeId]
              : undefined;
            const serialized = type?.trackingMode === "SERIALIZED";
            const equipmentError = errors[`items.${index}.equipmentTypeId`];
            const quantityError = errors[`items.${index}.quantity`];
            const assetError = errors[`items.${index}.assetId`];
            const sourceError = errors[`items.${index}.assignmentItemId`];

            return (
              <li
                key={line.uid}
                className="rounded-lg border border-line p-3 md:p-4"
              >
                <fieldset className="space-y-3">
                  <legend className="text-label font-semibold uppercase tracking-[0.06em] text-ink-secondary">
                    Line {index + 1}
                  </legend>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field
                      id={`${lineIdPrefix}-${line.uid}-source`}
                      label="Source"
                      hint={
                        sources.status === "loading"
                          ? "Loading open assignments…"
                          : sources.status === "error"
                            ? (sources.message ??
                              "Assignments could not be loaded.")
                            : "Assignment lines are optional."
                      }
                      error={sourceError}
                    >
                      {(field) => (
                        <Select
                          value={line.assignmentItemId}
                          onValueChange={(value) =>
                            selectSource(line.uid, value)
                          }
                          disabled={!baseId || sources.status === "loading"}
                        >
                          <SelectTrigger
                            id={field.id}
                            aria-invalid={field["aria-invalid"]}
                            aria-describedby={field["aria-describedby"]}
                            className="h-11 w-full md:h-9"
                          >
                            <SelectValue placeholder="Available stock" />
                          </SelectTrigger>
                          <SelectContent>
                            {groupedSources.map((group) => (
                              <SelectGroup key={group.id}>
                                <SelectLabel>{group.label}</SelectLabel>
                                {group.items.map((item) => (
                                  <SelectItem
                                    key={item.assignmentItemId}
                                    value={item.assignmentItemId}
                                  >
                                    {equipmentName(item.equipmentTypeId)}
                                    {item.assetId
                                      ? ` · ${item.assetId.slice(0, 8)}…`
                                      : ""}{" "}
                                    · {item.outstandingQty} outstanding
                                  </SelectItem>
                                ))}
                              </SelectGroup>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                    </Field>

                    <Field
                      id={`${lineIdPrefix}-${line.uid}-equipment`}
                      label="Equipment"
                      required
                      error={equipmentError}
                    >
                      {(field) => (
                        <Select
                          value={line.equipmentTypeId}
                          disabled={Boolean(line.assignmentItemId)}
                          onValueChange={(value) => {
                            const nextType = equipmentById.get(value);
                            updateLine(line.uid, {
                              equipmentTypeId: value,
                              quantity:
                                nextType?.trackingMode === "SERIALIZED"
                                  ? "1"
                                  : "",
                              assetId: "",
                            });
                            clearErrors(`items.${index}.`);
                          }}
                        >
                          <SelectTrigger
                            id={field.id}
                            aria-invalid={field["aria-invalid"]}
                            aria-describedby={field["aria-describedby"]}
                            className="h-11 w-full md:h-9"
                          >
                            <SelectValue placeholder="Choose equipment" />
                          </SelectTrigger>
                          <SelectContent>
                            {equipment.map((option) => (
                              <SelectItem key={option.id} value={option.id}>
                                {option.name} (
                                {option.trackingMode === "SERIALIZED"
                                  ? "serialized"
                                  : option.unitOfMeasure}
                                )
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                    </Field>

                    <Field
                      id={`${lineIdPrefix}-${line.uid}-quantity`}
                      label="Quantity"
                      required
                      error={quantityError}
                    >
                      {(field) => (
                        <Input
                          {...field}
                          type="number"
                          inputMode="numeric"
                          min={1}
                          max={source?.outstandingQty}
                          step={1}
                          value={line.quantity}
                          readOnly={serialized}
                          onChange={(event) =>
                            updateLine(line.uid, {
                              quantity: event.target.value,
                            })
                          }
                          className="h-11 font-mono tabular-nums md:h-9"
                        />
                      )}
                    </Field>

                    {serialized && !line.assignmentItemId ? (
                      <Field
                        id={`${lineIdPrefix}-${line.uid}-asset`}
                        label="Asset ID"
                        required
                        hint="The in-stock asset to expend."
                        error={assetError}
                      >
                        {(field) => (
                          <Input
                            {...field}
                            value={line.assetId}
                            onChange={(event) =>
                              updateLine(line.uid, {
                                assetId: event.target.value,
                              })
                            }
                            spellCheck={false}
                            placeholder="01930fa2-1c3b-7d4e-8f90-123456789abc"
                            className="h-11 font-mono text-xs md:h-9"
                          />
                        )}
                      </Field>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-ink-muted">
                      {line.assignmentItemId && source ? (
                        <>
                          From assignment:{" "}
                          <span className="text-ink-secondary">
                            {source.assigneeName}
                          </span>{" "}
                          · outstanding{" "}
                          <span className="font-mono tabular-nums">
                            {formatQuantity(source.outstandingQty)}
                          </span>
                        </>
                      ) : balance ? (
                        <>
                          Available at base:{" "}
                          <span className="font-mono tabular-nums text-ink-secondary">
                            {formatQuantity(balance.availableQty)}
                          </span>{" "}
                          {serialized
                            ? "units"
                            : (type?.unitOfMeasure ?? "units")}
                        </>
                      ) : balances.status === "loading" ? (
                        "Checking availability…"
                      ) : (
                        "Availability is checked when you submit."
                      )}
                    </p>
                    <div className="flex items-center gap-2">
                      {sources.status === "error" ? (
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={sources.reload}
                          className="min-h-11 md:min-h-8"
                        >
                          <RotateCcw aria-hidden="true" />
                          Retry
                        </Button>
                      ) : null}
                      {lines.length > 1 ? (
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => removeLine(line.uid)}
                          className="min-h-11 text-danger hover:bg-danger-soft hover:text-danger md:min-h-8"
                        >
                          <Trash2 aria-hidden="true" />
                          Remove line
                        </Button>
                      ) : null}
                    </div>
                  </div>
                </fieldset>
              </li>
            );
          })}
        </ol>
      </section>

      <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center justify-end gap-2 border-t border-line bg-paper/95 px-4 py-3 backdrop-blur md:static md:mx-0 md:border-0 md:bg-transparent md:p-0">
        <Button asChild variant="outline" className="min-h-11 md:min-h-9">
          <Link href="/expenditures">Cancel</Link>
        </Button>
        <Button type="submit" className="min-h-11 min-w-44 md:min-h-9">
          Review expenditure
        </Button>
      </div>
    </form>
  );
}
