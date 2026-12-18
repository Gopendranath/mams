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
  const idempotencyKey = useRef(newIdempotencyKey());

  const fieldId = (field: string) => `${prefix}-${field}`;
  const errorId = (field: string) => `${prefix}-${field}-error`;
  const selectedEquipment = equipmentTypes.find(
    (equipment) => equipment.id === equipmentTypeId,
  );
  const serialized = selectedEquipment?.trackingMode === "SERIALIZED";
  const unit = selectedEquipment?.unitOfMeasure ?? "units";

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

  function validate(): FieldErrors {
    const next: FieldErrors = {};
    const delta = Number(quantity);
    const trimmedReason = reason.trim();
    if (!baseId) next.baseId = "Choose a base.";
    if (!equipmentTypeId) {
      next.equipmentTypeId = "Choose an equipment type.";
    }
    if (!Number.isInteger(delta) || delta === 0) {
      next.quantity = "Enter a non-zero whole number.";
    }
    if (trimmedReason.length < 5 || trimmedReason.length > 500) {
      next.reason = "Reason must be 5 to 500 characters.";
    }
    if (serialized && assetId.trim().length === 0) {
      next.assetId = "A serialized adjustment needs the asset ID.";
    }
    return next;
  }

  function focusFirstError(next: FieldErrors) {
    const order: Array<[keyof FieldErrors, string]> = [
      ["baseId", fieldId("baseId")],
      ["equipmentTypeId", fieldId("equipmentTypeId")],
      ["quantity", fieldId("quantity")],
      ["reason", fieldId("reason")],
      ["assetId", fieldId("assetId")],
    ];
    const first = order.find(([field]) => next[field] !== undefined);
    if (first) {
      requestAnimationFrame(() => {
        document.getElementById(first[1])?.focus();
      });
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = validate();
    if (Object.keys(next).length > 0) {
      setErrors(next);
      focusFirstError(next);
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
        { headers: { "Idempotency-Key": idempotencyKey.current } },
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

  const noOptions = bases.length === 0 || equipmentTypes.length === 0;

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
            <div className="space-y-1.5">
              <span
                id={fieldId("baseId-label")}
                className="text-sm font-medium leading-none"
              >
                Base
              </span>
              <Select
                value={baseId || undefined}
                onValueChange={(value) => {
                  setBaseId(value);
                  invalidateKey();
                }}
              >
                <SelectTrigger
                  id={fieldId("baseId")}
                  className="h-11 w-full md:h-9"
                  aria-labelledby={fieldId("baseId-label")}
                  aria-invalid={errors.baseId ? true : undefined}
                  aria-describedby={
                    errors.baseId ? errorId("baseId") : undefined
                  }
                >
                  <SelectValue placeholder="Choose a base" />
                </SelectTrigger>
                <SelectContent>
                  {bases.map((base) => (
                    <SelectItem key={base.id} value={base.id}>
                      {base.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {errors.baseId ? (
                <p id={errorId("baseId")} className="text-xs text-danger">
                  {errors.baseId}
                </p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <span
                id={fieldId("equipmentTypeId-label")}
                className="text-sm font-medium leading-none"
              >
                Equipment
              </span>
              <Select
                value={equipmentTypeId || undefined}
                onValueChange={(value) => {
                  setEquipmentTypeId(value);
                  setAssetId("");
                  invalidateKey();
                }}
              >
                <SelectTrigger
                  id={fieldId("equipmentTypeId")}
                  className="h-11 w-full md:h-9"
                  aria-labelledby={fieldId("equipmentTypeId-label")}
                  aria-invalid={errors.equipmentTypeId ? true : undefined}
                  aria-describedby={
                    errors.equipmentTypeId
                      ? errorId("equipmentTypeId")
                      : undefined
                  }
                >
                  <SelectValue placeholder="Choose equipment" />
                </SelectTrigger>
                <SelectContent>
                  {equipmentTypes.map((equipment) => (
                    <SelectItem key={equipment.id} value={equipment.id}>
                      {equipment.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {errors.equipmentTypeId ? (
                <p
                  id={errorId("equipmentTypeId")}
                  className="text-xs text-danger"
                >
                  {errors.equipmentTypeId}
                </p>
              ) : null}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor={fieldId("quantity")}>
                Quantity delta ({unit})
              </Label>
              <Input
                id={fieldId("quantity")}
                name="quantityDelta"
                type="number"
                step={1}
                inputMode="numeric"
                value={quantity}
                onChange={(event) => {
                  setQuantity(event.target.value);
                  invalidateKey();
                }}
                placeholder="e.g. -5 or 12"
                className="h-11 md:h-9"
                aria-invalid={errors.quantity ? true : undefined}
                aria-describedby={
                  errors.quantity
                    ? errorId("quantity")
                    : `${prefix}-quantity-help`
                }
              />
              {errors.quantity ? (
                <p id={errorId("quantity")} className="text-xs text-danger">
                  {errors.quantity}
                </p>
              ) : (
                <p
                  id={`${prefix}-quantity-help`}
                  className="text-xs text-ink-muted"
                >
                  Positive adds stock; negative removes it. Assigned stock can
                  never exceed on-hand.
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor={fieldId("occurredAt")}>
                Business date (optional)
              </Label>
              <Input
                id={fieldId("occurredAt")}
                name="occurredAt"
                type="date"
                value={occurredAt}
                onChange={(event) => {
                  setOccurredAt(event.target.value);
                  invalidateKey();
                }}
                className="h-11 md:h-9"
                aria-describedby={`${prefix}-occurred-help`}
              />
              <p
                id={`${prefix}-occurred-help`}
                className="text-xs text-ink-muted"
              >
                Defaults to today (UTC). Future dates are rejected.
              </p>
            </div>
          </div>

          {serialized ? (
            <div className="space-y-1.5">
              <Label htmlFor={fieldId("assetId")}>Asset ID</Label>
              <Input
                id={fieldId("assetId")}
                name="assetId"
                value={assetId}
                onChange={(event) => {
                  setAssetId(event.target.value);
                  invalidateKey();
                }}
                placeholder="Serialized equipment requires an IN_STOCK asset"
                className="h-11 md:h-9"
                aria-invalid={errors.assetId ? true : undefined}
                aria-describedby={
                  errors.assetId ? errorId("assetId") : undefined
                }
              />
              {errors.assetId ? (
                <p id={errorId("assetId")} className="text-xs text-danger">
                  {errors.assetId}
                </p>
              ) : null}
            </div>
          ) : null}

          <div className="space-y-1.5">
            <Label htmlFor={fieldId("reason")}>Reason</Label>
            <textarea
              id={fieldId("reason")}
              name="reason"
              rows={3}
              maxLength={500}
              value={reason}
              onChange={(event) => {
                setReason(event.target.value);
                invalidateKey();
              }}
              placeholder="What happened, and why the ledger changes"
              className="min-h-24 w-full rounded-md border border-input bg-transparent px-2.5 py-2 text-base outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 md:text-sm"
              aria-invalid={errors.reason ? true : undefined}
              aria-describedby={
                errors.reason ? errorId("reason") : `${prefix}-reason-help`
              }
            />
            {errors.reason ? (
              <p id={errorId("reason")} className="text-xs text-danger">
                {errors.reason}
              </p>
            ) : (
              <p
                id={`${prefix}-reason-help`}
                className="text-xs text-ink-muted"
              >
                5 to 500 characters. The reason is stored with the adjustment.
              </p>
            )}
          </div>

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
