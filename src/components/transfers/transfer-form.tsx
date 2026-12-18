"use client";

import { Loader2, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, type ReactNode, useRef, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  ApiError,
  apiRequest,
  newIdempotencyKey,
} from "@/components/transfers/api-client";
import { formatQuantity } from "@/components/transfers/format";
import type { BaseOption, EquipmentOption } from "@/components/transfers/types";
import type { TransferDetailDto } from "@/server/modules/transfers/types";

type LineDraft = {
  key: string;
  equipmentTypeId: string;
  quantity: string;
  assetIdsText: string;
};

type TransferFormProps = {
  mode: "create" | "edit";
  bases: BaseOption[];
  equipmentTypes: EquipmentOption[];
  /** Required in edit mode. */
  transfer?: TransferDetailDto;
};

const TEXTAREA_CLASSES =
  "w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-base transition-colors outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 md:text-sm";

const MAX_NOTES = 2000;

function parseAssetIds(text: string): string[] {
  const ids = text
    .split(/[\s,]+/)
    .map((value) => value.trim())
    .filter((value) => value.length > 0);
  return [...new Set(ids)];
}

function fieldId(path: string): string {
  return `transfer-field-${path.replaceAll(".", "-")}`;
}

function buildTransferSchema(types: ReadonlyMap<string, EquipmentOption>) {
  return z
    .object({
      sourceBaseId: z.string().min(1, "Choose a source base."),
      destinationBaseId: z.string().min(1, "Choose a destination base."),
      notes: z
        .string()
        .max(MAX_NOTES, `Notes are limited to ${MAX_NOTES} characters.`),
      lines: z
        .array(
          z.object({
            equipmentTypeId: z.string(),
            quantity: z.string(),
            assetIdsText: z.string(),
          }),
        )
        .min(1, "Add at least one line."),
    })
    .superRefine((value, ctx) => {
      if (value.sourceBaseId === value.destinationBaseId) {
        ctx.addIssue({
          code: "custom",
          path: ["destinationBaseId"],
          message: "Source and destination must be different bases.",
        });
      }

      const seen = new Set<string>();
      value.lines.forEach((line, index) => {
        if (!line.equipmentTypeId) {
          ctx.addIssue({
            code: "custom",
            path: ["lines", index, "equipmentTypeId"],
            message: "Choose equipment for this line.",
          });
          return;
        }
        if (seen.has(line.equipmentTypeId)) {
          ctx.addIssue({
            code: "custom",
            path: ["lines", index, "equipmentTypeId"],
            message: "This equipment is already on another line.",
          });
        }
        seen.add(line.equipmentTypeId);

        const type = types.get(line.equipmentTypeId);
        if (type?.trackingMode === "SERIALIZED") {
          if (parseAssetIds(line.assetIdsText).length === 0) {
            ctx.addIssue({
              code: "custom",
              path: ["lines", index, "assetIdsText"],
              message: "Enter at least one asset ID.",
            });
          }
        } else {
          const quantity = Number(line.quantity);
          if (
            line.quantity.trim() === "" ||
            !Number.isInteger(quantity) ||
            quantity <= 0
          ) {
            ctx.addIssue({
              code: "custom",
              path: ["lines", index, "quantity"],
              message: "Enter a whole quantity greater than zero.",
            });
          }
        }
      });
    });
}

type SchemaIssue = { path: PropertyKey[]; message: string };

function issuesToErrors(issues: SchemaIssue[]): Record<string, string> {
  const nextErrors: Record<string, string> = {};
  for (const issue of issues) {
    const key = issue.path.join(".");
    if (!nextErrors[key]) nextErrors[key] = issue.message;
  }
  return nextErrors;
}

function focusFirstIssue(issues: SchemaIssue[]): void {
  const firstPath = issues[0]?.path.join(".");
  if (firstPath) document.getElementById(fieldId(firstPath))?.focus();
}

function buildTransferItems(
  lines: Array<{
    equipmentTypeId: string;
    quantity: string;
    assetIdsText: string;
  }>,
  typeById: ReadonlyMap<string, EquipmentOption>,
) {
  return lines.map((line) => {
    const type = typeById.get(line.equipmentTypeId);
    return type?.trackingMode === "SERIALIZED"
      ? {
          equipmentTypeId: line.equipmentTypeId,
          assetIds: parseAssetIds(line.assetIdsText),
        }
      : {
          equipmentTypeId: line.equipmentTypeId,
          quantity: Number(line.quantity),
        };
  });
}

function apiErrorState(caught: ApiError): {
  message: string;
  conflict: boolean;
  fieldErrors: Record<string, string> | null;
} {
  const details = caught.details as
    | { fieldErrors?: Record<string, string[]> }
    | undefined;
  let fieldErrors: Record<string, string> | null = null;
  if (details?.fieldErrors) {
    fieldErrors = {};
    for (const [key, messages] of Object.entries(details.fieldErrors)) {
      fieldErrors[key] = messages.join(" ");
    }
  }
  return {
    message: `${caught.message}${caught.requestId ? ` Request ID: ${caught.requestId}` : ""}`,
    conflict: caught.code === "CONFLICT",
    fieldErrors,
  };
}

function submitErrorMessage(caught: unknown): {
  message: string;
  conflict: boolean;
  fieldErrors: Record<string, string> | null;
} {
  if (caught instanceof ApiError) return apiErrorState(caught);
  return {
    message: "Something went wrong. Check your connection and try again.",
    conflict: false,
    fieldErrors: null,
  };
}

type TransferPayload =
  | {
      version: number;
      destinationBaseId: string;
      notes: string | null;
      items: ReturnType<typeof buildTransferItems>;
    }
  | {
      sourceBaseId: string;
      destinationBaseId: string;
      notes?: string;
      items: ReturnType<typeof buildTransferItems>;
    };

function buildTransferPayload({
  isEdit,
  transfer,
  sourceBaseId,
  destinationBaseId,
  notes,
  items,
}: {
  isEdit: boolean;
  transfer?: TransferDetailDto;
  sourceBaseId: string;
  destinationBaseId: string;
  notes: string;
  items: ReturnType<typeof buildTransferItems>;
}): TransferPayload {
  const trimmedNotes = notes.trim();
  if (isEdit && transfer) {
    return {
      version: transfer.version,
      destinationBaseId,
      notes: trimmedNotes.length > 0 ? trimmedNotes : null,
      items,
    };
  }
  return {
    sourceBaseId,
    destinationBaseId,
    ...(trimmedNotes.length > 0 ? { notes: trimmedNotes } : {}),
    items,
  };
}

function idempotencyHeaders(
  isEdit: boolean,
  payload: TransferPayload,
  createKeyRef: { current: { key: string; fingerprint: string } | null },
): Record<string, string> {
  if (isEdit) return {};
  const fingerprint = JSON.stringify(payload);
  if (createKeyRef.current?.fingerprint !== fingerprint) {
    createKeyRef.current = { key: newIdempotencyKey(), fingerprint };
  }
  return { "Idempotency-Key": createKeyRef.current.key };
}

function transferRequest(
  isEdit: boolean,
  transfer?: TransferDetailDto,
): { url: string; method: "PATCH" | "POST" } {
  if (isEdit && transfer) {
    return { url: `/api/v1/transfers/${transfer.id}`, method: "PATCH" };
  }
  return { url: "/api/v1/transfers", method: "POST" };
}

function savedMessage(isEdit: boolean): string {
  return isEdit ? "Draft saved." : "Draft created.";
}

function submitLabel(pending: boolean, isEdit: boolean): string {
  if (pending) return isEdit ? "Saving…" : "Creating…";
  return isEdit ? "Save draft" : "Create draft";
}

function FieldMessage({
  id,
  error,
  hint,
}: {
  id: string;
  error?: string;
  hint?: ReactNode;
}) {
  if (error) {
    return (
      <p id={id} className="text-xs text-danger">
        {error}
      </p>
    );
  }
  if (!hint) return null;
  return (
    <p id={id} className="text-xs text-ink-muted">
      {hint}
    </p>
  );
}

function RouteSection({
  isEdit,
  transfer,
  bases,
  destinationBases,
  sourceBaseId,
  destinationBaseId,
  errors,
  onSourceChange,
  onDestinationChange,
}: {
  isEdit: boolean;
  transfer?: TransferDetailDto;
  bases: BaseOption[];
  destinationBases: BaseOption[];
  sourceBaseId: string;
  destinationBaseId: string;
  errors: Record<string, string>;
  onSourceChange: (value: string) => void;
  onDestinationChange: (value: string) => void;
}) {
  return (
    <fieldset className="rounded-xl bg-card p-5 shadow-card">
      <legend className="px-1 text-title font-semibold text-ink">Route</legend>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        {isEdit && transfer ? (
          <div className="grid gap-1.5">
            <span className="text-sm font-medium text-ink">Source base</span>
            <div className="rounded-md border border-line bg-surface-sunken px-3 py-2 text-sm">
              <span className="font-mono text-mono">
                {transfer.sourceBase.code}
              </span>{" "}
              {transfer.sourceBase.name}
            </div>
            <p className="text-xs text-ink-muted">
              The source base cannot change. Create a new transfer instead.
            </p>
          </div>
        ) : (
          <div className="grid gap-1.5">
            <span
              id="transfer-source-label"
              className="text-sm font-medium text-ink"
            >
              Source base
            </span>
            <Select value={sourceBaseId} onValueChange={onSourceChange}>
              <SelectTrigger
                id={fieldId("sourceBaseId")}
                aria-labelledby="transfer-source-label"
                aria-invalid={errors.sourceBaseId ? true : undefined}
                aria-describedby={
                  errors.sourceBaseId
                    ? `${fieldId("sourceBaseId")}-message`
                    : `${fieldId("sourceBaseId")}-hint`
                }
                className="h-11 w-full md:h-8"
              >
                <SelectValue placeholder="Choose the dispatching base" />
              </SelectTrigger>
              <SelectContent>
                {bases.map((base) => (
                  <SelectItem key={base.id} value={base.id}>
                    {base.code} · {base.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FieldMessage
              id={`${fieldId("sourceBaseId")}-message`}
              error={errors.sourceBaseId}
            />
            <p
              id={`${fieldId("sourceBaseId")}-hint`}
              className="text-xs text-ink-muted"
            >
              Stock leaves this base when the transfer is dispatched.
            </p>
          </div>
        )}

        <div className="grid gap-1.5">
          <span
            id="transfer-destination-label"
            className="text-sm font-medium text-ink"
          >
            Destination base
          </span>
          <Select value={destinationBaseId} onValueChange={onDestinationChange}>
            <SelectTrigger
              id={fieldId("destinationBaseId")}
              aria-labelledby="transfer-destination-label"
              aria-invalid={errors.destinationBaseId ? true : undefined}
              aria-describedby={
                errors.destinationBaseId
                  ? `${fieldId("destinationBaseId")}-message`
                  : `${fieldId("destinationBaseId")}-hint`
              }
              className="h-11 w-full md:h-8"
            >
              <SelectValue placeholder="Choose the receiving base" />
            </SelectTrigger>
            <SelectContent>
              {destinationBases.map((base) => (
                <SelectItem key={base.id} value={base.id}>
                  {base.code} · {base.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <FieldMessage
            id={`${fieldId("destinationBaseId")}-message`}
            error={errors.destinationBaseId}
          />
          <p
            id={`${fieldId("destinationBaseId")}-hint`}
            className="text-xs text-ink-muted"
          >
            Stock enters this base only when it confirms receipt.
          </p>
          {destinationBases.length === 0 ? (
            <p className="text-xs text-warn">
              No other base is available in your scope. Ask an Admin for access
              to the destination base.
            </p>
          ) : null}
        </div>
      </div>
    </fieldset>
  );
}

function EquipmentTypeField({
  line,
  index,
  equipmentTypes,
  usedElsewhere,
  error,
  onChange,
}: {
  line: LineDraft;
  index: number;
  equipmentTypes: EquipmentOption[];
  usedElsewhere: ReadonlySet<string>;
  error?: string;
  onChange: (patch: Partial<LineDraft>) => void;
}) {
  return (
    <div className="grid gap-1.5">
      <span
        id={`line-${index}-equipment-label`}
        className="text-sm font-medium text-ink"
      >
        Equipment type
      </span>
      <Select
        value={line.equipmentTypeId || undefined}
        onValueChange={(value) => onChange({ equipmentTypeId: value })}
      >
        <SelectTrigger
          id={fieldId(`lines.${index}.equipmentTypeId`)}
          aria-labelledby={`line-${index}-equipment-label`}
          aria-invalid={error ? true : undefined}
          aria-describedby={
            error
              ? `${fieldId(`lines.${index}.equipmentTypeId`)}-error`
              : undefined
          }
          className="h-11 w-full md:h-8"
        >
          <SelectValue placeholder="Choose equipment" />
        </SelectTrigger>
        <SelectContent>
          {equipmentTypes.map((option) => (
            <SelectItem
              key={option.id}
              value={option.id}
              disabled={usedElsewhere.has(option.id)}
            >
              {option.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {error ? (
        <p
          id={`${fieldId(`lines.${index}.equipmentTypeId`)}-error`}
          className="text-xs text-danger"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}

function AssetIdsField({
  line,
  index,
  error,
  onChange,
}: {
  line: LineDraft;
  index: number;
  error?: string;
  onChange: (patch: Partial<LineDraft>) => void;
}) {
  const assetCount = parseAssetIds(line.assetIdsText).length;
  return (
    <div className="grid gap-1.5 sm:col-span-2">
      <Label htmlFor={fieldId(`lines.${index}.assetIdsText`)}>Asset IDs</Label>
      <textarea
        id={fieldId(`lines.${index}.assetIdsText`)}
        rows={3}
        value={line.assetIdsText}
        onChange={(event) => onChange({ assetIdsText: event.target.value })}
        aria-invalid={error ? true : undefined}
        aria-describedby={
          error
            ? `${fieldId(`lines.${index}.assetIdsText`)}-error`
            : `${fieldId(`lines.${index}.assetIdsText`)}-hint`
        }
        className={TEXTAREA_CLASSES}
        placeholder={"One asset ID per line\n01930f91-…\n01930f92-…"}
        spellCheck={false}
        autoCapitalize="none"
        autoCorrect="off"
      />
      {error ? (
        <p
          id={`${fieldId(`lines.${index}.assetIdsText`)}-error`}
          className="text-xs text-danger"
        >
          {error}
        </p>
      ) : (
        <p
          id={`${fieldId(`lines.${index}.assetIdsText`)}-hint`}
          className="text-xs text-ink-muted"
        >
          {formatQuantity(assetCount)} {assetCount === 1 ? "asset" : "assets"}{" "}
          selected. Each asset must be in stock at the source base; the line
          quantity equals the asset count.
        </p>
      )}
    </div>
  );
}

function QuantityField({
  line,
  index,
  type,
  error,
  onChange,
}: {
  line: LineDraft;
  index: number;
  type?: EquipmentOption;
  error?: string;
  onChange: (patch: Partial<LineDraft>) => void;
}) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={fieldId(`lines.${index}.quantity`)}>
        Quantity
        {type ? (
          <span className="font-normal text-ink-muted">
            ({type.unitOfMeasure})
          </span>
        ) : null}
      </Label>
      <Input
        id={fieldId(`lines.${index}.quantity`)}
        type="number"
        min={1}
        step={1}
        inputMode="numeric"
        value={line.quantity}
        onChange={(event) => onChange({ quantity: event.target.value })}
        aria-invalid={error ? true : undefined}
        aria-describedby={
          error ? `${fieldId(`lines.${index}.quantity`)}-error` : undefined
        }
        className="h-11 md:h-8"
      />
      {error ? (
        <p
          id={`${fieldId(`lines.${index}.quantity`)}-error`}
          className="text-xs text-danger"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}

function TransferLineCard({
  line,
  index,
  lines,
  type,
  equipmentTypes,
  errors,
  onChange,
  onRemove,
}: {
  line: LineDraft;
  index: number;
  lines: LineDraft[];
  type?: EquipmentOption;
  equipmentTypes: EquipmentOption[];
  errors: Record<string, string>;
  onChange: (patch: Partial<LineDraft>) => void;
  onRemove: () => void;
}) {
  const usedElsewhere = new Set(
    lines
      .filter((_, i) => i !== index)
      .map((other) => other.equipmentTypeId)
      .filter((id) => id.length > 0),
  );

  return (
    <fieldset className="rounded-lg border border-line bg-surface p-4">
      <legend className="sr-only">Line {index + 1}</legend>
      <div className="flex items-center justify-between gap-3">
        <p className="text-label font-semibold uppercase text-ink-muted">
          Line {index + 1}
        </p>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onRemove}
          disabled={lines.length === 1}
          className="text-ink-muted hover:text-danger"
        >
          <Trash2 aria-hidden="true" />
          Remove
        </Button>
      </div>

      <div className="mt-3 grid gap-4 sm:grid-cols-2">
        <EquipmentTypeField
          line={line}
          index={index}
          equipmentTypes={equipmentTypes}
          usedElsewhere={usedElsewhere}
          error={errors[`lines.${index}.equipmentTypeId`]}
          onChange={onChange}
        />
        {type?.trackingMode === "SERIALIZED" ? (
          <AssetIdsField
            line={line}
            index={index}
            error={errors[`lines.${index}.assetIdsText`]}
            onChange={onChange}
          />
        ) : (
          <QuantityField
            line={line}
            index={index}
            type={type}
            error={errors[`lines.${index}.quantity`]}
            onChange={onChange}
          />
        )}
      </div>
    </fieldset>
  );
}

function TransferLinesSection({
  lines,
  equipmentTypes,
  typeById,
  errors,
  onAddLine,
  onUpdateLine,
  onRemoveLine,
}: {
  lines: LineDraft[];
  equipmentTypes: EquipmentOption[];
  typeById: ReadonlyMap<string, EquipmentOption>;
  errors: Record<string, string>;
  onAddLine: () => void;
  onUpdateLine: (index: number, patch: Partial<LineDraft>) => void;
  onRemoveLine: (index: number) => void;
}) {
  return (
    <fieldset className="rounded-xl bg-card p-5 shadow-card">
      <legend className="sr-only">Transfer lines</legend>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-title font-semibold text-ink">Lines</h2>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onAddLine}
          disabled={lines.length >= equipmentTypes.length}
        >
          <Plus aria-hidden="true" />
          Add line
        </Button>
      </div>

      {errors.items ? (
        <p className="mt-2 text-xs text-danger">{errors.items}</p>
      ) : null}

      <div className="mt-4 grid gap-4">
        {lines.map((line, index) => (
          <TransferLineCard
            key={line.key}
            line={line}
            index={index}
            lines={lines}
            type={typeById.get(line.equipmentTypeId)}
            equipmentTypes={equipmentTypes}
            errors={errors}
            onChange={(patch) => onUpdateLine(index, patch)}
            onRemove={() => onRemoveLine(index)}
          />
        ))}
      </div>
    </fieldset>
  );
}

function NotesSection({
  notes,
  error,
  onChange,
}: {
  notes: string;
  error?: string;
  onChange: (value: string) => void;
}) {
  return (
    <fieldset className="rounded-xl bg-card p-5 shadow-card">
      <legend className="px-1 text-title font-semibold text-ink">Notes</legend>
      <div className="mt-4 grid gap-1.5">
        <Label htmlFor="transfer-notes">
          Notes
          <span className="font-normal text-ink-muted">(optional)</span>
        </Label>
        <textarea
          id="transfer-notes"
          rows={4}
          maxLength={MAX_NOTES}
          value={notes}
          onChange={(event) => onChange(event.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={
            error ? "transfer-notes-error" : "transfer-notes-hint"
          }
          className={TEXTAREA_CLASSES}
          placeholder="Why is this equipment moving?"
        />
        {error ? (
          <p id="transfer-notes-error" className="text-xs text-danger">
            {error}
          </p>
        ) : (
          <p id="transfer-notes-hint" className="text-xs text-ink-muted">
            <span className="font-mono tabular-nums">{notes.length}</span> of{" "}
            {MAX_NOTES} characters.
          </p>
        )}
      </div>
    </fieldset>
  );
}

function TransferFormAlert({
  formError,
  conflict,
  transfer,
}: {
  formError: string | null;
  conflict: boolean;
  transfer?: TransferDetailDto;
}) {
  if (!formError) return null;
  return (
    <Alert variant="destructive">
      <AlertTitle>Could not save the transfer</AlertTitle>
      <AlertDescription>
        <p>{formError}</p>
        {conflict && transfer ? (
          <p className="mt-1">
            This draft changed since you opened it.{" "}
            <Link
              href={`/transfers/${transfer.id}`}
              className="underline underline-offset-4"
            >
              Review the latest version
            </Link>{" "}
            before editing again.
          </p>
        ) : null}
      </AlertDescription>
    </Alert>
  );
}

function TransferFormActions({
  pending,
  isEdit,
  transfer,
}: {
  pending: boolean;
  isEdit: boolean;
  transfer?: TransferDetailDto;
}) {
  return (
    <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center justify-end gap-2 border-t border-line bg-background/95 px-4 py-3 backdrop-blur md:static md:mx-0 md:border-0 md:bg-transparent md:p-0 md:backdrop-blur-none">
      <Button asChild variant="ghost" className="h-11 md:h-8">
        <Link href={transfer ? `/transfers/${transfer.id}` : "/transfers"}>
          Cancel
        </Link>
      </Button>
      <Button type="submit" disabled={pending} className="h-11 md:h-8">
        {pending ? (
          <Loader2
            className="animate-spin motion-reduce:animate-none"
            aria-hidden="true"
          />
        ) : null}
        {submitLabel(pending, isEdit)}
      </Button>
    </div>
  );
}

/**
 * Create and draft-edit form. Client validation mirrors the server schema for
 * fast feedback only; the REST endpoint stays authoritative and its error
 * envelope is shown without discarding input.
 */
export function TransferForm({
  mode,
  bases,
  equipmentTypes,
  transfer,
}: TransferFormProps) {
  const isEdit = mode === "edit" && transfer !== undefined;
  const router = useRouter();

  const initialLines: LineDraft[] = transfer
    ? transfer.items.map((item, index) => ({
        key: `line-${index}`,
        equipmentTypeId: item.equipmentTypeId,
        quantity: String(item.quantity),
        assetIdsText: item.assetIds?.join("\n") ?? "",
      }))
    : [
        {
          key: "line-0",
          equipmentTypeId: "",
          quantity: "",
          assetIdsText: "",
        },
      ];

  const [sourceBaseId, setSourceBaseId] = useState(
    transfer?.sourceBase.id ?? "",
  );
  const [destinationBaseId, setDestinationBaseId] = useState(
    transfer?.destinationBase.id ?? "",
  );
  const [notes, setNotes] = useState(transfer?.notes ?? "");
  const [lines, setLines] = useState<LineDraft[]>(initialLines);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [pending, setPending] = useState(false);

  const nextLineKey = useRef(initialLines.length);
  const createKeyRef = useRef<{ key: string; fingerprint: string } | null>(
    null,
  );

  const typeById = new Map(equipmentTypes.map((type) => [type.id, type]));

  function updateLine(index: number, patch: Partial<LineDraft>) {
    setLines((current) =>
      current.map((line, i) => (i === index ? { ...line, ...patch } : line)),
    );
  }

  function addLine() {
    const key = `line-${nextLineKey.current}`;
    nextLineKey.current += 1;
    setLines((current) => [
      ...current,
      { key, equipmentTypeId: "", quantity: "", assetIdsText: "" },
    ]);
  }

  function removeLine(index: number) {
    setLines((current) => current.filter((_, i) => i !== index));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;

    setErrors({});
    setFormError(null);
    setConflict(false);

    const parsed = buildTransferSchema(typeById).safeParse({
      sourceBaseId,
      destinationBaseId,
      notes,
      lines,
    });

    if (!parsed.success) {
      setErrors(issuesToErrors(parsed.error.issues));
      focusFirstIssue(parsed.error.issues);
      return;
    }

    const payload = buildTransferPayload({
      isEdit,
      transfer,
      sourceBaseId,
      destinationBaseId,
      notes,
      items: buildTransferItems(parsed.data.lines, typeById),
    });
    const headers = idempotencyHeaders(isEdit, payload, createKeyRef);
    const request = transferRequest(isEdit, transfer);

    setPending(true);
    try {
      const result = await apiRequest<TransferDetailDto>(request.url, {
        method: request.method,
        headers,
        body: JSON.stringify(payload),
      });
      toast.success(savedMessage(isEdit));
      router.push(`/transfers/${result.id}`);
    } catch (caught) {
      const state = submitErrorMessage(caught);
      setFormError(state.message);
      setConflict(state.conflict);
      if (state.fieldErrors) setErrors(state.fieldErrors);
    } finally {
      setPending(false);
    }
  }

  const destinationBases = bases.filter((base) => base.id !== sourceBaseId);

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      aria-label="Transfer draft form"
      className="flex max-w-[760px] flex-col gap-6"
    >
      <TransferFormAlert
        formError={formError}
        conflict={conflict}
        transfer={transfer}
      />

      <RouteSection
        isEdit={isEdit}
        transfer={transfer}
        bases={bases}
        destinationBases={destinationBases}
        sourceBaseId={sourceBaseId}
        destinationBaseId={destinationBaseId}
        errors={errors}
        onSourceChange={setSourceBaseId}
        onDestinationChange={setDestinationBaseId}
      />

      <TransferLinesSection
        lines={lines}
        equipmentTypes={equipmentTypes}
        typeById={typeById}
        errors={errors}
        onAddLine={addLine}
        onUpdateLine={updateLine}
        onRemoveLine={removeLine}
      />

      <NotesSection notes={notes} error={errors.notes} onChange={setNotes} />

      <TransferFormActions
        pending={pending}
        isEdit={isEdit}
        transfer={transfer}
      />
    </form>
  );
}
