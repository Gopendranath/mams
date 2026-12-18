"use client";

import { Pencil, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  ApiRequestError,
  conflictField,
  errorMessage,
  fieldErrors,
  requestJson,
} from "./client-api";
import {
  categoryValues,
  equipmentCreateFormSchema,
  equipmentEditFormSchema,
  firstErrorField,
  toFieldErrors,
  trackingModeValues,
} from "./form-schemas";
import { FormField } from "./form-field";
import { SuggestionCombobox } from "./suggestion-combobox";
import type {
  EquipmentCategoryValue,
  EquipmentView,
  FieldErrors,
  TrackingModeValue,
} from "./types";

const UOM_SUGGESTIONS = [
  "UNIT",
  "ROUND",
  "MAGAZINE",
  "KG",
  "L",
  "SET",
  "BOX",
] as const;

const CATEGORY_LABELS: Record<EquipmentCategoryValue, string> = {
  VEHICLE: "Vehicle",
  WEAPON: "Weapon",
  AMMUNITION: "Ammunition",
  OTHER: "Other",
};

const TRACKING_LABELS: Record<TrackingModeValue, string> = {
  QUANTITY: "Quantity",
  SERIALIZED: "Serialized",
};

type EquipmentFormDialogProps = {
  equipment?: EquipmentView;
};

/**
 * Create or edit a catalog entry. Tracking mode is fixed after creation
 * because changing it would reinterpret existing stock (LLD 03 DR-3).
 */
export function EquipmentFormDialog({ equipment }: EquipmentFormDialogProps) {
  const router = useRouter();
  const uid = useId();
  const isEdit = equipment !== undefined;
  const ids = {
    name: `${uid}-name`,
    category: `${uid}-category`,
    tracking: `${uid}-tracking`,
    uom: `${uid}-uom`,
    active: `${uid}-active`,
  };

  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [name, setName] = useState(equipment?.name ?? "");
  const [category, setCategory] = useState<EquipmentCategoryValue>(
    equipment?.category ?? "OTHER",
  );
  const [trackingMode, setTrackingMode] = useState<TrackingModeValue>(
    equipment?.trackingMode ?? "QUANTITY",
  );
  const [unitOfMeasure, setUnitOfMeasure] = useState(
    equipment?.unitOfMeasure ?? "",
  );
  const [isActive, setIsActive] = useState(equipment?.isActive ?? true);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);

  function reset() {
    setName(equipment?.name ?? "");
    setCategory(equipment?.category ?? "OTHER");
    setTrackingMode(equipment?.trackingMode ?? "QUANTITY");
    setUnitOfMeasure(equipment?.unitOfMeasure ?? "");
    setIsActive(equipment?.isActive ?? true);
    setErrors({});
    setFormError(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    if (equipment) {
      const parsed = equipmentEditFormSchema.safeParse({
        name,
        category,
        unitOfMeasure,
        isActive,
      });
      if (!parsed.success) {
        const next = toFieldErrors(parsed.error);
        setErrors(next);
        const first = firstErrorField(next, ["name", "unitOfMeasure"]);
        if (first) {
          document.getElementById(ids[first as "name" | "uom"])?.focus();
        }
        return;
      }

      const payload: {
        name?: string;
        category?: EquipmentCategoryValue;
        unitOfMeasure?: string;
        isActive?: boolean;
      } = {};
      if (parsed.data.name !== equipment.name) payload.name = parsed.data.name;
      if (parsed.data.category !== equipment.category) {
        payload.category = parsed.data.category;
      }
      if (parsed.data.unitOfMeasure !== equipment.unitOfMeasure) {
        payload.unitOfMeasure = parsed.data.unitOfMeasure;
      }
      if (parsed.data.isActive !== equipment.isActive) {
        payload.isActive = parsed.data.isActive;
      }
      if (Object.keys(payload).length === 0) {
        toast.info("No changes to save.");
        return;
      }

      setPending(true);
      try {
        await requestJson(
          `/api/v1/equipment-types/${equipment.id}`,
          "PATCH",
          payload,
        );
        toast.success(`Equipment ${parsed.data.name} updated.`);
        setOpen(false);
        router.refresh();
      } catch (error) {
        handleApiError(error);
      } finally {
        setPending(false);
      }
      return;
    }

    const parsed = equipmentCreateFormSchema.safeParse({
      name,
      category,
      trackingMode,
      unitOfMeasure,
    });
    if (!parsed.success) {
      const next = toFieldErrors(parsed.error);
      setErrors(next);
      const first = firstErrorField(next, ["name", "unitOfMeasure"]);
      if (first) {
        document.getElementById(ids[first as "name" | "uom"])?.focus();
      }
      return;
    }

    setPending(true);
    try {
      await requestJson("/api/v1/equipment-types", "POST", parsed.data);
      toast.success(`Equipment ${parsed.data.name} created.`);
      setOpen(false);
      reset();
      router.refresh();
    } catch (error) {
      handleApiError(error);
    } finally {
      setPending(false);
    }
  }

  function handleApiError(error: unknown) {
    const details =
      error instanceof ApiRequestError ? error.details : undefined;
    setFormError(errorMessage(error));
    const next = fieldErrors(details);
    const conflict = conflictField(details);
    if (conflict && !next[conflict]) {
      next[conflict] = "This name is already in use.";
    }
    setErrors(next);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (pending) return;
        setOpen(next);
        if (!next) reset();
      }}
    >
      <DialogTrigger asChild>
        {equipment ? (
          <Button
            variant="ghost"
            size="sm"
            aria-label={`Edit ${equipment.name}`}
          >
            <Pencil aria-hidden="true" />
            Edit
          </Button>
        ) : (
          <Button>
            <Plus aria-hidden="true" />
            Create equipment
          </Button>
        )}
      </DialogTrigger>
      <DialogContent
        showCloseButton={!pending}
        className="sm:max-w-lg"
        aria-describedby={`${uid}-description`}
      >
        <DialogHeader>
          <DialogTitle className="font-normal text-headline">
            {equipment ? `Edit ${equipment.name}` : "Create equipment"}
          </DialogTitle>
          <DialogDescription id={`${uid}-description`}>
            The catalog is shared by every base. Tracking mode is fixed once
            stock exists.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          {formError ? (
            <Alert variant="destructive">
              <AlertTitle>
                {isEdit
                  ? "Could not update the equipment"
                  : "Could not create the equipment"}
              </AlertTitle>
              <AlertDescription>{formError}</AlertDescription>
            </Alert>
          ) : null}

          <FormField id={ids.name} label="Name" required error={errors.name}>
            <Input
              id={ids.name}
              value={name}
              onChange={(event) => setName(event.target.value)}
              autoComplete="off"
              aria-invalid={Boolean(errors.name)}
              aria-describedby={errors.name ? `${ids.name}-error` : undefined}
            />
          </FormField>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id={ids.category} label="Category">
              <Select
                value={category}
                onValueChange={(value) =>
                  setCategory(value as EquipmentCategoryValue)
                }
              >
                <SelectTrigger id={ids.category} className="h-9 w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {categoryValues.map((value) => (
                    <SelectItem key={value} value={value}>
                      {CATEGORY_LABELS[value]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>

            <FormField
              id={ids.tracking}
              label="Tracking mode"
              hint={
                isEdit
                  ? "Fixed after creation."
                  : "Quantity counts units; serialized tracks each asset."
              }
            >
              <Select
                value={trackingMode}
                onValueChange={(value) =>
                  setTrackingMode(value as TrackingModeValue)
                }
                disabled={isEdit}
              >
                <SelectTrigger id={ids.tracking} className="h-9 w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {trackingModeValues.map((value) => (
                    <SelectItem key={value} value={value}>
                      {TRACKING_LABELS[value]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
          </div>

          <FormField
            id={ids.uom}
            label="Unit of measure"
            required
            hint="An uppercase token such as UNIT, ROUND, MAGAZINE, KG or L."
            error={errors.unitOfMeasure}
          >
            <SuggestionCombobox
              id={ids.uom}
              value={unitOfMeasure}
              suggestions={UOM_SUGGESTIONS}
              onChange={setUnitOfMeasure}
              autoComplete="off"
              spellCheck={false}
              className="font-mono uppercase"
              aria-invalid={errors.unitOfMeasure ? true : undefined}
              aria-describedby={
                errors.unitOfMeasure ? `${ids.uom}-error` : `${ids.uom}-hint`
              }
            />
          </FormField>

          {isEdit ? (
            <div className="flex items-start gap-2.5 rounded-md border border-line px-3 py-2.5">
              <input
                id={ids.active}
                type="checkbox"
                checked={isActive}
                onChange={(event) => setIsActive(event.target.checked)}
                className="mt-0.5 size-4 accent-field"
              />
              <label htmlFor={ids.active} className="min-w-0 text-sm">
                <span className="font-medium text-ink">Active equipment</span>
                <span className="block text-xs text-ink-muted">
                  Inactive types keep history but accept no new line items.
                </span>
              </label>
            </div>
          ) : null}

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={pending}>
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" disabled={pending}>
              {pending
                ? "Saving…"
                : isEdit
                  ? "Save changes"
                  : "Create equipment"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
