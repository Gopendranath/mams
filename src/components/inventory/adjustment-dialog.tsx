"use client";

import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { type FormEvent, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ApiRequestError, newIdempotencyKey, postJson } from "@/lib/api-client";
import { formatSignedQuantity } from "@/lib/format";

export interface AdjustmentBaseOption {
  id: string;
  label: string;
}

export interface AdjustmentEquipmentOption {
  id: string;
  label: string;
  trackingMode: "QUANTITY" | "SERIALIZED";
  unitOfMeasure: string;
}

interface AdjustmentResponse {
  id: string;
  baseId: string;
  equipmentTypeId: string;
  quantityDelta: number;
  reason: string;
  balance: { onHandQty: number; assignedQty: number; availableQty: number };
}

interface FieldErrors {
  baseId?: string;
  equipmentTypeId?: string;
  quantity?: string;
  reason?: string;
  assetId?: string;
  form?: string;
}

type AdjustmentDialogProps = {
  bases: AdjustmentBaseOption[];
  equipmentTypes: AdjustmentEquipmentOption[];
  defaultBaseId?: string;
  defaultEquipmentTypeId?: string;
};

interface AdjustmentDraft {
  baseId: string;
  equipmentTypeId: string;
  quantity: string;
  reason: string;
  assetId: string;
}

function validateAdjustment(
  draft: AdjustmentDraft,
  serialized: boolean,
): FieldErrors {
  const next: FieldErrors = {};
  const delta = Number(draft.quantity);
  const trimmedReason = draft.reason.trim();
  if (!draft.baseId) next.baseId = "Choose a base.";
  if (!draft.equipmentTypeId) {
    next.equipmentTypeId = "Choose an equipment type.";
  }
  if (!Number.isInteger(delta) || delta === 0) {
    next.quantity = "Enter a non-zero whole number.";
  }
  if (trimmedReason.length < 5 || trimmedReason.length > 500) {
    next.reason = "Reason must be 5 to 500 characters.";
  }
  if (serialized && draft.assetId.trim().length === 0) {
    next.assetId = "A serialized adjustment needs the asset ID.";
  }
  return next;
}

function focusFirstError(
  next: FieldErrors,
  getFieldId: (field: string) => string,
) {
  const order: Array<[keyof FieldErrors, string]> = [
    ["baseId", getFieldId("baseId")],
    ["equipmentTypeId", getFieldId("equipmentTypeId")],
    ["quantity", getFieldId("quantity")],
    ["reason", getFieldId("reason")],
    ["assetId", getFieldId("assetId")],
  ];
  const first = order.find(([field]) => next[field] !== undefined);
  if (first) {
    requestAnimationFrame(() => {
      document.getElementById(first[1])?.focus();
    });
  }
}

type SelectFieldProps = {
  id: string;
  labelId: string;
  label: string;
  placeholder: string;
  value: string;
  error?: string;
  errorId: string;
  options: readonly { id: string; label: string }[];
  onChange: (value: string) => void;
};

function SelectField({
  id,
  labelId,
  label,
  placeholder,
  value,
  error,
  errorId,
  options,
  onChange,
}: SelectFieldProps) {
  return (
    <div className="space-y-1.5">
      <span id={labelId} className="text-sm font-medium leading-none">
        {label}
      </span>
      <Select value={value || undefined} onValueChange={onChange}>
        <SelectTrigger
          id={id}
          className="h-11 w-full md:h-9"
          aria-labelledby={labelId}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
        >
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.id} value={option.id}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {error ? (
        <p id={errorId} className="text-xs text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

type QuantityFieldProps = {
  id: string;
  helpId: string;
  errorId: string;
  unit: string;
  value: string;
  error?: string;
  onChange: (value: string) => void;
};

function QuantityField({
  id,
  helpId,
  errorId,
  unit,
  value,
  error,
  onChange,
}: QuantityFieldProps) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>Quantity delta ({unit})</Label>
      <Input
        id={id}
        name="quantityDelta"
        type="number"
        step={1}
        inputMode="numeric"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder="e.g. -5 or 12"
        className="h-11 md:h-9"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : helpId}
      />
      {error ? (
        <p id={errorId} className="text-xs text-danger">
          {error}
        </p>
      ) : (
        <p id={helpId} className="text-xs text-ink-muted">
          Positive adds stock; negative removes it. Assigned stock can never
          exceed on-hand.
        </p>
      )}
    </div>
  );
}

type OccurredAtFieldProps = {
  id: string;
  helpId: string;
  value: string;
  onChange: (value: string) => void;
};

function OccurredAtField({
  id,
  helpId,
  value,
  onChange,
}: OccurredAtFieldProps) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>Business date (optional)</Label>
      <Input
        id={id}
        name="occurredAt"
        type="date"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-11 md:h-9"
        aria-describedby={helpId}
      />
      <p id={helpId} className="text-xs text-ink-muted">
        Defaults to today (UTC). Future dates are rejected.
      </p>
    </div>
  );
}

type AssetIdFieldProps = {
  id: string;
  errorId: string;
  value: string;
  error?: string;
  onChange: (value: string) => void;
};

function AssetIdField({
  id,
  errorId,
  value,
  error,
  onChange,
}: AssetIdFieldProps) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>Asset ID</Label>
      <Input
        id={id}
        name="assetId"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder="Serialized equipment requires an IN_STOCK asset"
        className="h-11 md:h-9"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
      />
      {error ? (
        <p id={errorId} className="text-xs text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

type ReasonFieldProps = {
  id: string;
  helpId: string;
  errorId: string;
  value: string;
  error?: string;
  onChange: (value: string) => void;
};

function ReasonField({
  id,
  helpId,
  errorId,
  value,
  error,
  onChange,
}: ReasonFieldProps) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>Reason</Label>
      <textarea
        id={id}
        name="reason"
        rows={3}
        maxLength={500}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder="What happened, and why the ledger changes"
        className="min-h-24 w-full rounded-md border border-input bg-transparent px-2.5 py-2 text-base outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 md:text-sm"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : helpId}
      />
      {error ? (
        <p id={errorId} className="text-xs text-danger">
          {error}
        </p>
      ) : (
        <p id={helpId} className="text-xs text-ink-muted">
          5 to 500 characters. The reason is stored with the adjustment.
        </p>
      )}
    </div>
  );
}

/**
 * Admin-only correction form. The API is the authority: the dialog only
 * pre-validates for a useful message, then accepts the server's balance.
 */
export function AdjustmentDialog({
  bases,
  equipmentTypes,
  defaultBaseId,
  defaultEquipmentTypeId,
}: AdjustmentDialogProps) {
  const router = useRouter();
  const prefix = useId();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [baseId, setBaseId] = useState(defaultBaseId ?? "");
  const [equipmentTypeId, setEquipmentTypeId] = useState(
    defaultEquipmentTypeId ?? "",
  );
  const [quantity, setQuantity] = useState("");
  const [reason, setReason] = useState("");
  const [occurredAt, setOccurredAt] = useState("");
  const [assetId, setAssetId] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const idempotencyKey = useRef<string | null>(null);

  const fieldId = (field: string) => `${prefix}-${field}`;
  const errorId = (field: string) => `${prefix}-${field}-error`;
  const selectedEquipment = equipmentTypes.find(
    (equipment) => equipment.id === equipmentTypeId,
  );
  const serialized = selectedEquipment?.trackingMode === "SERIALIZED";
  const unit = selectedEquipment?.unitOfMeasure ?? "units";
  const noOptions = bases.length === 0 || equipmentTypes.length === 0;

  function currentIdempotencyKey(): string {
    idempotencyKey.current ??= newIdempotencyKey();
    return idempotencyKey.current;
  }

  function invalidateKey() {
    idempotencyKey.current = newIdempotencyKey();
    setErrors((previous) =>
      previous.form ? { ...previous, form: undefined } : previous,
    );
  }

  function resetForm() {
    setBaseId(defaultBaseId ?? "");
    setEquipmentTypeId(defaultEquipmentTypeId ?? "");
    setQuantity("");
    setReason("");
    setOccurredAt("");
    setAssetId("");
    setErrors({});
    idempotencyKey.current = newIdempotencyKey();
  }

  function handleOpenChange(next: boolean) {
    if (pending) return;
    setOpen(next);
    if (next) setErrors({});
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = validateAdjustment(
      { baseId, equipmentTypeId, quantity, reason, assetId },
      serialized,
    );
    if (Object.keys(next).length > 0) {
      setErrors(next);
      focusFirstError(next, fieldId);
      return;
    }

    setPending(true);
    setErrors({});
    try {
      const result = await postJson<AdjustmentResponse>(
        "/api/v1/inventory/adjustments",
        {
          baseId,
          equipmentTypeId,
          quantityDelta: Number(quantity),
          reason: reason.trim(),
          ...(occurredAt ? { occurredAt } : {}),
          ...(serialized && assetId.trim() ? { assetId: assetId.trim() } : {}),
        },
        { headers: { "Idempotency-Key": currentIdempotencyKey() } },
      );
      const baseLabel =
        bases.find((base) => base.id === baseId)?.label ?? "the base";
      const equipmentLabel = selectedEquipment?.label ?? "equipment";
      toast.success("Adjustment recorded", {
        description: `${formatSignedQuantity(result.quantityDelta)} ${unit} · ${equipmentLabel} · ${baseLabel}. On hand is now ${result.balance.onHandQty}.`,
      });
      setOpen(false);
      resetForm();
      router.refresh();
    } catch (error) {
      if (error instanceof ApiRequestError) {
        setErrors({
          form:
            error.code === "INSUFFICIENT_STOCK"
              ? `${error.message} Reduce the quantity or check the base balance.`
              : error.message,
        });
      } else {
        setErrors({
          form: "The adjustment could not be recorded. Check your connection and retry.",
        });
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button className="h-11 md:h-9">
          <Plus aria-hidden="true" />
          Adjust stock
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-headline font-normal">
            Adjust stock
          </DialogTitle>
          <DialogDescription>
            Posts a signed ledger correction. Every adjustment is audited and
            updates the balance projection in the same transaction.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <div className="grid gap-4 sm:grid-cols-2">
            <SelectField
              id={fieldId("baseId")}
              labelId={fieldId("baseId-label")}
              label="Base"
              placeholder="Choose a base"
              value={baseId}
              error={errors.baseId}
              errorId={errorId("baseId")}
              options={bases}
              onChange={(value) => {
                setBaseId(value);
                invalidateKey();
              }}
            />
            <SelectField
              id={fieldId("equipmentTypeId")}
              labelId={fieldId("equipmentTypeId-label")}
              label="Equipment"
              placeholder="Choose equipment"
              value={equipmentTypeId}
              error={errors.equipmentTypeId}
              errorId={errorId("equipmentTypeId")}
              options={equipmentTypes}
              onChange={(value) => {
                setEquipmentTypeId(value);
                setAssetId("");
                invalidateKey();
              }}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <QuantityField
              id={fieldId("quantity")}
              helpId={`${prefix}-quantity-help`}
              errorId={errorId("quantity")}
              unit={unit}
              value={quantity}
              error={errors.quantity}
              onChange={(value) => {
                setQuantity(value);
                invalidateKey();
              }}
            />
            <OccurredAtField
              id={fieldId("occurredAt")}
              helpId={`${prefix}-occurred-help`}
              value={occurredAt}
              onChange={(value) => {
                setOccurredAt(value);
                invalidateKey();
              }}
            />
          </div>

          {serialized ? (
            <AssetIdField
              id={fieldId("assetId")}
              errorId={errorId("assetId")}
              value={assetId}
              error={errors.assetId}
              onChange={(value) => {
                setAssetId(value);
                invalidateKey();
              }}
            />
          ) : null}

          <ReasonField
            id={fieldId("reason")}
            helpId={`${prefix}-reason-help`}
            errorId={errorId("reason")}
            value={reason}
            error={errors.reason}
            onChange={(value) => {
              setReason(value);
              invalidateKey();
            }}
          />

          {errors.form ? (
            <Alert variant="destructive">
              <AlertTitle>Adjustment not recorded</AlertTitle>
              <AlertDescription>{errors.form}</AlertDescription>
            </Alert>
          ) : null}

          {noOptions ? (
            <p className="text-xs text-ink-muted">
              A base and an active equipment type are required before an
              adjustment can be recorded.
            </p>
          ) : null}

          <DialogFooter className="gap-2">
            <DialogClose asChild>
              <Button
                type="button"
                variant="outline"
                disabled={pending}
                className="h-11 md:h-9"
              >
                Cancel
              </Button>
            </DialogClose>
            <Button
              type="submit"
              disabled={pending || noOptions}
              className="h-11 md:h-9"
            >
              {pending ? "Recording…" : "Record adjustment"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
