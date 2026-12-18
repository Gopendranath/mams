"use client";

import { Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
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
import { formatQuantity } from "./format";
import { Textarea } from "./textarea";
import type { BalanceJson, BaseOption, EquipmentOption } from "./types";
import { useBalances, type BalancesState } from "./use-balances";
import { useIdempotencyKey } from "./use-idempotency";

type AssignmentFormProps = {
  bases: BaseOption[];
  equipment: EquipmentOption[];
  today: string;
};

interface LineState {
  uid: number;
  equipmentTypeId: string;
  quantity: string;
  assetIdsText: string;
}

type AssigneeDraft = {
  name: string;
  serviceNumber: string;
  rank: string;
  unit: string;
};

type AssignmentPayload = {
  baseId: string;
  assignee: {
    name: string;
    serviceNumber: string;
    rank: string;
    unit: string;
  };
  assignedAt: string;
  notes?: string;
  items: Array<Record<string, unknown>>;
};

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const ASSET_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const assigneeSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Enter the assignee's name.")
    .max(200, "Keep the name under 200 characters."),
  serviceNumber: z
    .string()
    .trim()
    .min(1, "Enter the service number.")
    .max(64, "Keep the service number under 64 characters."),
  rank: z
    .string()
    .trim()
    .min(1, "Enter the rank.")
    .max(64, "Keep the rank under 64 characters."),
  unit: z
    .string()
    .trim()
    .min(1, "Enter the unit.")
    .max(120, "Keep the unit under 120 characters."),
});

const headerSchema = z.object({
  baseId: z.string().min(1, "Choose a base."),
  assignedAt: z.string().regex(DATE_PATTERN, "Choose a date."),
  notes: z.string().max(1000, "Keep notes under 1000 characters."),
});

function addIssues(
  errors: Record<string, string>,
  result: z.ZodSafeParseResult<unknown>,
  prefix: string,
): void {
  if (result.success) return;
  for (const issue of result.error.issues) {
    const key = [prefix, ...issue.path.map(String)]
      .filter((part) => part.length > 0)
      .join(".");
    if (!errors[key]) errors[key] = issue.message;
  }
}

function parseAssetIds(value: string): string[] {
  return value
    .split(/[\s,;]+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

type AssignmentInput = {
  baseId: string;
  assignedAt: string;
  assignee: AssigneeDraft;
  notes: string;
  lines: LineState[];
  equipmentById: ReadonlyMap<string, EquipmentOption>;
  today: string;
};

function validateAssignment({
  baseId,
  assignedAt,
  assignee,
  notes,
  lines,
  equipmentById,
  today,
}: AssignmentInput):
  | { ok: true; payload: AssignmentPayload }
  | { ok: false; errors: Record<string, string> } {
  const nextErrors: Record<string, string> = {};

  addIssues(nextErrors, assigneeSchema.safeParse(assignee), "assignee");
  const header = headerSchema.safeParse({ baseId, assignedAt, notes });
  addIssues(nextErrors, header, "");
  if (assignedAt > today) {
    nextErrors.assignedAt = "The date cannot be in the future.";
  }
  if (lines.length === 0) {
    nextErrors.items = "Add at least one line.";
  }

  const quantityTypes = new Map<string, number>();
  const seenAssetIds = new Map<string, number>();
  const items: Array<Record<string, unknown>> = [];

  lines.forEach((line, index) => {
    const type = equipmentById.get(line.equipmentTypeId);
    if (!type) {
      nextErrors[`items.${index}.equipmentTypeId`] = "Choose equipment.";
      return;
    }
    if (type.trackingMode === "SERIALIZED") {
      const assetIds = parseAssetIds(line.assetIdsText);
      if (assetIds.length === 0) {
        nextErrors[`items.${index}.assetIds`] = "Enter at least one asset ID.";
        return;
      }
      if (assetIds.some((id) => !ASSET_ID_PATTERN.test(id))) {
        nextErrors[`items.${index}.assetIds`] =
          "Every asset ID must be a valid UUID.";
        return;
      }
      if (new Set(assetIds).size !== assetIds.length) {
        nextErrors[`items.${index}.assetIds`] =
          "This line repeats an asset ID.";
        return;
      }
      for (const assetId of assetIds) {
        const previous = seenAssetIds.get(assetId);
        if (previous !== undefined) {
          nextErrors[`items.${index}.assetIds`] =
            `Asset already used on line ${previous + 1}.`;
          return;
        }
        seenAssetIds.set(assetId, index);
      }
      items.push({ equipmentTypeId: type.id, assetIds });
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
    const previous = quantityTypes.get(type.id);
    if (previous !== undefined) {
      nextErrors[`items.${index}.equipmentTypeId`] =
        `Already entered on line ${previous + 1}. Combine the quantities.`;
      return;
    }
    quantityTypes.set(type.id, index);
    items.push({ equipmentTypeId: type.id, quantity });
  });

  if (Object.keys(nextErrors).length > 0) {
    return { ok: false, errors: nextErrors };
  }

  return {
    ok: true,
    payload: {
      baseId,
      assignee: {
        name: assignee.name.trim(),
        serviceNumber: assignee.serviceNumber.trim(),
        rank: assignee.rank.trim(),
        unit: assignee.unit.trim(),
      },
      assignedAt,
      ...(notes.trim().length > 0 ? { notes: notes.trim() } : {}),
      items,
    },
  };
}

function AssigneeFields({
  assignee,
  errors,
  onChange,
}: {
  assignee: AssigneeDraft;
  errors: Record<string, string>;
  onChange: (field: keyof AssigneeDraft, value: string) => void;
}) {
  return (
    <section
      aria-labelledby="assignee-heading"
      className="space-y-4 rounded-xl bg-card p-4 shadow-card md:p-6"
    >
      <div>
        <h2 id="assignee-heading" className="text-title font-semibold text-ink">
          Assignee
        </h2>
        <p className="text-xs text-ink-muted">
          Who receives the equipment. Recorded on the document, not a user
          account.
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          id="assignee-name"
          label="Full name"
          required
          error={errors["assignee.name"]}
        >
          {(field) => (
            <Input
              {...field}
              value={assignee.name}
              onChange={(event) => onChange("name", event.target.value)}
              autoComplete="off"
              maxLength={200}
              className="h-11 md:h-9"
            />
          )}
        </Field>
        <Field
          id="assignee-service-number"
          label="Service number"
          required
          error={errors["assignee.serviceNumber"]}
        >
          {(field) => (
            <Input
              {...field}
              value={assignee.serviceNumber}
              onChange={(event) =>
                onChange("serviceNumber", event.target.value)
              }
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              maxLength={64}
              className="h-11 font-mono md:h-9"
            />
          )}
        </Field>
        <Field
          id="assignee-rank"
          label="Rank"
          required
          error={errors["assignee.rank"]}
        >
          {(field) => (
            <Input
              {...field}
              value={assignee.rank}
              onChange={(event) => onChange("rank", event.target.value)}
              autoComplete="off"
              maxLength={64}
              className="h-11 md:h-9"
            />
          )}
        </Field>
        <Field
          id="assignee-unit"
          label="Unit"
          required
          error={errors["assignee.unit"]}
        >
          {(field) => (
            <Input
              {...field}
              value={assignee.unit}
              onChange={(event) => onChange("unit", event.target.value)}
              autoComplete="off"
              maxLength={120}
              className="h-11 md:h-9"
            />
          )}
        </Field>
      </div>
    </section>
  );
}

function AssignmentHeaderFields({
  bases,
  baseId,
  assignedAt,
  today,
  notes,
  errors,
  onBaseChange,
  onAssignedAtChange,
  onNotesChange,
}: {
  bases: BaseOption[];
  baseId: string;
  assignedAt: string;
  today: string;
  notes: string;
  errors: Record<string, string>;
  onBaseChange: (value: string) => void;
  onAssignedAtChange: (value: string) => void;
  onNotesChange: (value: string) => void;
}) {
  return (
    <section
      aria-labelledby="assignment-heading"
      className="space-y-4 rounded-xl bg-card p-4 shadow-card md:p-6"
    >
      <h2 id="assignment-heading" className="text-title font-semibold text-ink">
        Assignment
      </h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="assignment-base" label="Base" required error={errors.baseId}>
          {(field) => (
            <Select value={baseId} onValueChange={onBaseChange}>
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
          id="assignment-date"
          label="Assigned on"
          required
          hint="The business date of the issue. Not in the future."
          error={errors.assignedAt}
        >
          {(field) => (
            <Input
              {...field}
              type="date"
              value={assignedAt}
              max={today}
              onChange={(event) => onAssignedAtChange(event.target.value)}
              className="h-11 md:h-9"
            />
          )}
        </Field>
        <Field
          id="assignment-notes"
          label="Notes"
          hint="Optional. Up to 1000 characters."
          error={errors.notes}
          className="sm:col-span-2"
        >
          {(field) => (
            <Textarea
              {...field}
              value={notes}
              onChange={(event) => onNotesChange(event.target.value)}
              maxLength={1000}
              rows={3}
            />
          )}
        </Field>
      </div>
    </section>
  );
}

function AssignmentLineCard({
  line,
  index,
  lineIdPrefix,
  equipment,
  type,
  balance,
  isCheckingAvailability,
  errors,
  canRemove,
  onEquipmentChange,
  onQuantityChange,
  onAssetIdsChange,
  onRemove,
}: {
  line: LineState;
  index: number;
  lineIdPrefix: string;
  equipment: EquipmentOption[];
  type?: EquipmentOption;
  balance?: BalanceJson;
  isCheckingAvailability: boolean;
  errors: { equipment?: string; quantity?: string; asset?: string };
  canRemove: boolean;
  onEquipmentChange: (value: string) => void;
  onQuantityChange: (value: string) => void;
  onAssetIdsChange: (value: string) => void;
  onRemove: () => void;
}) {
  return (
    <li className="rounded-lg border border-line p-3 md:p-4">
      <fieldset className="space-y-3">
        <legend className="text-label font-semibold uppercase tracking-[0.06em] text-ink-secondary">
          Line {index + 1}
        </legend>
        <div className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <Field
            id={`${lineIdPrefix}-${line.uid}-equipment`}
            label="Equipment"
            required
            error={errors.equipment}
          >
            {(field) => (
              <Select
                value={line.equipmentTypeId}
                onValueChange={onEquipmentChange}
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

          {type?.trackingMode === "SERIALIZED" ? (
            <Field
              id={`${lineIdPrefix}-${line.uid}-assets`}
              label="Asset IDs"
              required
              hint="One per line, comma or space."
              error={errors.asset}
            >
              {(field) => (
                <Textarea
                  {...field}
                  value={line.assetIdsText}
                  onChange={(event) => onAssetIdsChange(event.target.value)}
                  rows={2}
                  spellCheck={false}
                  placeholder="01930fa2-1c3b-7d4e-8f90-123456789abc"
                  className="min-h-11 font-mono text-xs md:min-h-9"
                />
              )}
            </Field>
          ) : (
            <Field
              id={`${lineIdPrefix}-${line.uid}-quantity`}
              label="Quantity"
              required
              error={errors.quantity}
            >
              {(field) => (
                <Input
                  {...field}
                  type="number"
                  inputMode="numeric"
                  min={1}
                  step={1}
                  value={line.quantity}
                  onChange={(event) => onQuantityChange(event.target.value)}
                  className="h-11 font-mono tabular-nums md:h-9"
                />
              )}
            </Field>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-ink-muted">
            {balance ? (
              <>
                Available at base:{" "}
                <span className="font-mono tabular-nums text-ink-secondary">
                  {formatQuantity(balance.availableQty)}
                </span>{" "}
                {type?.trackingMode === "SERIALIZED"
                  ? "units"
                  : (type?.unitOfMeasure ?? "units")}
              </>
            ) : isCheckingAvailability ? (
              "Checking availability…"
            ) : (
              "Availability is checked when you submit."
            )}
          </p>
          {canRemove ? (
            <Button
              type="button"
              variant="ghost"
              onClick={onRemove}
              className="min-h-11 text-danger hover:bg-danger-soft hover:text-danger md:min-h-8"
            >
              <Trash2 aria-hidden="true" />
              Remove line
            </Button>
          ) : null}
        </div>
      </fieldset>
    </li>
  );
}

function AssignmentLinesSection({
  lines,
  equipment,
  equipmentById,
  balances,
  errors,
  lineIdPrefix,
  onAddLine,
  onUpdateLine,
  onClearErrors,
  onRemoveLine,
}: {
  lines: LineState[];
  equipment: EquipmentOption[];
  equipmentById: ReadonlyMap<string, EquipmentOption>;
  balances: BalancesState;
  errors: Record<string, string>;
  lineIdPrefix: string;
  onAddLine: () => void;
  onUpdateLine: (uid: number, patch: Partial<LineState>) => void;
  onClearErrors: (prefix: string) => void;
  onRemoveLine: (uid: number) => void;
}) {
  return (
    <section
      aria-labelledby="lines-heading"
      className="space-y-4 rounded-xl bg-card p-4 shadow-card md:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="lines-heading" className="text-title font-semibold text-ink">
            Lines
          </h2>
          <p className="text-xs text-ink-muted">
            Quantity-tracked equipment takes a count. Serialized equipment takes
            one asset ID per unit.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          onClick={onAddLine}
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
        {lines.map((line, index) => (
          <AssignmentLineCard
            key={line.uid}
            line={line}
            index={index}
            lineIdPrefix={lineIdPrefix}
            equipment={equipment}
            type={equipmentById.get(line.equipmentTypeId)}
            balance={
              line.equipmentTypeId
                ? balances.byEquipmentType[line.equipmentTypeId]
                : undefined
            }
            isCheckingAvailability={balances.status === "loading"}
            errors={{
              equipment: errors[`items.${index}.equipmentTypeId`],
              quantity: errors[`items.${index}.quantity`],
              asset: errors[`items.${index}.assetIds`],
            }}
            canRemove={lines.length > 1}
            onEquipmentChange={(value) => {
              onUpdateLine(line.uid, {
                equipmentTypeId: value,
                quantity: "",
                assetIdsText: "",
              });
              onClearErrors(`items.${index}.`);
            }}
            onQuantityChange={(value) =>
              onUpdateLine(line.uid, { quantity: value })
            }
            onAssetIdsChange={(value) =>
              onUpdateLine(line.uid, { assetIdsText: value })
            }
            onRemove={() => onRemoveLine(line.uid)}
          />
        ))}
      </ol>
    </section>
  );
}

/**
 * Assign equipment form (LLD 07 §5.4). Validation mirrors the server schema
 * for fast feedback only; the REST command remains authoritative and the
 * Idempotency-Key is stable across retries of the same payload.
 */
export function AssignmentForm({
  bases,
  equipment,
  today,
}: AssignmentFormProps) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const nextLineUid = useRef(1);
  const { keyFor, reset: resetKey } = useIdempotencyKey();

  const [baseId, setBaseId] = useState(
    bases.length === 1 ? (bases[0]?.id ?? "") : "",
  );
  const [assignedAtOverride, setAssignedAtOverride] = useState<string | null>(
    null,
  );
  const assignedAt = assignedAtOverride ?? today;
  const [assignee, setAssignee] = useState<AssigneeDraft>({
    name: "",
    serviceNumber: "",
    rank: "",
    unit: "",
  });
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<LineState[]>([
    { uid: 0, equipmentTypeId: "", quantity: "", assetIdsText: "" },
  ]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<{
    message: string;
    details: Array<{ label: string; value: string }>;
  } | null>(null);
  const [pending, setPending] = useState(false);
  const [focusAttempt, setFocusAttempt] = useState(0);

  const balances = useBalances(baseId || null);
  const equipmentById = new Map(equipment.map((type) => [type.id, type]));
  const lineIdPrefix = useId();

  useEffect(() => {
    if (focusAttempt === 0) return;
    formRef.current
      ?.querySelector<HTMLElement>("[aria-invalid='true']")
      ?.focus();
  }, [focusAttempt]);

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

  function addLine(): void {
    nextLineUid.current += 1;
    setLines((current) => [
      ...current,
      {
        uid: nextLineUid.current,
        equipmentTypeId: "",
        quantity: "",
        assetIdsText: "",
      },
    ]);
    setErrors({});
  }

  function removeLine(uid: number): void {
    setLines((current) => current.filter((line) => line.uid !== uid));
    setErrors({});
  }

  async function handleSubmit(
    event: FormEvent<HTMLFormElement>,
  ): Promise<void> {
    event.preventDefault();
    const validation = validateAssignment({
      baseId,
      assignedAt,
      assignee,
      notes,
      lines,
      equipmentById,
      today,
    });
    if (!validation.ok) {
      setErrors(validation.errors);
      setFormError(null);
      setFocusAttempt((attempt) => attempt + 1);
      return;
    }

    setErrors({});
    setFormError(null);
    setPending(true);
    try {
      const fingerprint = JSON.stringify(validation.payload);
      const result = await postJson<{ id: string }>(
        "/api/v1/assignments",
        validation.payload,
        keyFor(fingerprint),
      );
      if (result.ok) {
        resetKey();
        toast.success("Assignment recorded.");
        router.push(`/assignments/${result.data.id}`);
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

  return (
    <form
      ref={formRef}
      noValidate
      onSubmit={handleSubmit}
      className="flex flex-col gap-6"
      aria-labelledby="assignment-form-title"
    >
      <h2 id="assignment-form-title" className="sr-only">
        Assign equipment
      </h2>

      {formError ? (
        <FormAlert message={formError.message} details={formError.details} />
      ) : null}

      <AssigneeFields
        assignee={assignee}
        errors={errors}
        onChange={(field, value) => {
          setAssignee((current) => ({ ...current, [field]: value }));
          clearErrors(`assignee.${field}`);
        }}
      />

      <AssignmentHeaderFields
        bases={bases}
        baseId={baseId}
        assignedAt={assignedAt}
        today={today}
        notes={notes}
        errors={errors}
        onBaseChange={(value) => {
          setBaseId(value);
          clearErrors("baseId");
        }}
        onAssignedAtChange={(value) => {
          setAssignedAtOverride(value);
          clearErrors("assignedAt");
        }}
        onNotesChange={(value) => {
          setNotes(value);
          clearErrors("notes");
        }}
      />

      <AssignmentLinesSection
        lines={lines}
        equipment={equipment}
        equipmentById={equipmentById}
        balances={balances}
        errors={errors}
        lineIdPrefix={lineIdPrefix}
        onAddLine={addLine}
        onUpdateLine={updateLine}
        onClearErrors={clearErrors}
        onRemoveLine={removeLine}
      />

      <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center justify-end gap-2 border-t border-line bg-paper/95 px-4 py-3 backdrop-blur md:static md:mx-0 md:border-0 md:bg-transparent md:p-0">
        <Button asChild variant="outline" className="min-h-11 md:min-h-9">
          <Link href="/assignments">Cancel</Link>
        </Button>
        <Button
          type="submit"
          disabled={pending}
          className="min-h-11 min-w-40 md:min-h-9"
        >
          {pending ? "Assigning…" : "Assign equipment"}
        </Button>
      </div>
    </form>
  );
}
