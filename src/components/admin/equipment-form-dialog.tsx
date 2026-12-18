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

type EquipmentFieldIds = {
  name: string;
  category: string;
  tracking: string;
  uom: string;
  active: string;
};

function equipmentFieldIds(uid: string): EquipmentFieldIds {
  return {
    name: `${uid}-name`,
    category: `${uid}-category`,
    tracking: `${uid}-tracking`,
    uom: `${uid}-uom`,
    active: `${uid}-active`,
  };
}

function focusInvalidEquipmentField(
  errors: FieldErrors,
  ids: EquipmentFieldIds,
) {
  const first = firstErrorField(errors, ["name", "unitOfMeasure"]);
  if (!first) return;
  const id = first === "unitOfMeasure" ? ids.uom : ids.name;
  document.getElementById(id)?.focus();
}

function changedEquipmentFields(
  data: {
    name: string;
    category: EquipmentCategoryValue;
    unitOfMeasure: string;
    isActive: boolean;
  },
  equipment: EquipmentView,
): {
  name?: string;
  category?: EquipmentCategoryValue;
  unitOfMeasure?: string;
  isActive?: boolean;
} {
  const payload: {
    name?: string;
    category?: EquipmentCategoryValue;
    unitOfMeasure?: string;
    isActive?: boolean;
  } = {};
  if (data.name !== equipment.name) payload.name = data.name;
  if (data.category !== equipment.category) payload.category = data.category;
  if (data.unitOfMeasure !== equipment.unitOfMeasure) {
    payload.unitOfMeasure = data.unitOfMeasure;
  }
  if (data.isActive !== equipment.isActive) payload.isActive = data.isActive;
  return payload;
}

function applyEquipmentApiError(
  error: unknown,
  setFormError: (message: string) => void,
  setErrors: (errors: FieldErrors) => void,
) {
  const details = error instanceof ApiRequestError ? error.details : undefined;
  setFormError(errorMessage(error));
  const next = fieldErrors(details);
  const conflict = conflictField(details);
  if (conflict && !next[conflict]) {
    next[conflict] = "This name is already in use.";
  }
  setErrors(next);
}

function useEquipmentForm(
  equipment: EquipmentView | undefined,
  ids: EquipmentFieldIds,
) {
  const router = useRouter();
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

  function handleOpenChange(next: boolean) {
    if (pending) return;
    setOpen(next);
    if (!next) reset();
  }

  async function submitEdit(equipmentToEdit: EquipmentView): Promise<boolean> {
    const parsed = equipmentEditFormSchema.safeParse({
      name,
      category,
      unitOfMeasure,
      isActive,
    });
    if (!parsed.success) {
      const next = toFieldErrors(parsed.error);
      setErrors(next);
      focusInvalidEquipmentField(next, ids);
      return false;
    }

    const payload = changedEquipmentFields(parsed.data, equipmentToEdit);
    if (Object.keys(payload).length === 0) {
      toast.info("No changes to save.");
      return false;
    }

    setPending(true);
    try {
      await requestJson(
        `/api/v1/equipment-types/${equipmentToEdit.id}`,
        "PATCH",
        payload,
      );
      toast.success(`Equipment ${parsed.data.name} updated.`);
      return true;
    } catch (error) {
      applyEquipmentApiError(error, setFormError, setErrors);
      return false;
    } finally {
      setPending(false);
    }
  }

  async function submitCreate(): Promise<boolean> {
    const parsed = equipmentCreateFormSchema.safeParse({
      name,
      category,
      trackingMode,
      unitOfMeasure,
    });
    if (!parsed.success) {
      const next = toFieldErrors(parsed.error);
      setErrors(next);
      focusInvalidEquipmentField(next, ids);
      return false;
    }

    setPending(true);
    try {
      await requestJson("/api/v1/equipment-types", "POST", parsed.data);
      toast.success(`Equipment ${parsed.data.name} created.`);
      return true;
    } catch (error) {
      applyEquipmentApiError(error, setFormError, setErrors);
      return false;
    } finally {
      setPending(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    const saved = equipment
      ? await submitEdit(equipment)
      : await submitCreate();
    if (!saved) return;
    setOpen(false);
    if (!equipment) reset();
    router.refresh();
  }

  return {
    open,
    handleOpenChange,
    pending,
    name,
    setName,
    category,
    setCategory,
    trackingMode,
    setTrackingMode,
    unitOfMeasure,
    setUnitOfMeasure,
    isActive,
    setIsActive,
    errors,
    formError,
    handleSubmit,
  };
}

function EquipmentDialogTrigger({ equipment }: { equipment?: EquipmentView }) {
  if (!equipment) {
    return (
      <DialogTrigger asChild>
        <Button>
          <Plus aria-hidden="true" />
          Create equipment
        </Button>
      </DialogTrigger>
    );
  }
  return (
    <DialogTrigger asChild>
      <Button variant="ghost" size="sm" aria-label={`Edit ${equipment.name}`}>
        <Pencil aria-hidden="true" />
        Edit
      </Button>
    </DialogTrigger>
  );
}

function EquipmentDialogHeader({
  equipment,
  uid,
}: {
  equipment?: EquipmentView;
  uid: string;
}) {
  return (
    <DialogHeader>
      <DialogTitle className="font-normal text-headline">
        {equipment ? `Edit ${equipment.name}` : "Create equipment"}
      </DialogTitle>
      <DialogDescription id={`${uid}-description`}>
        The catalog is shared by every base. Tracking mode is fixed once stock
        exists.
      </DialogDescription>
    </DialogHeader>
  );
}

function EquipmentFormAlert({
  formError,
  isEdit,
}: {
  formError: string | null;
  isEdit: boolean;
}) {
  if (!formError) return null;
  return (
    <Alert variant="destructive">
      <AlertTitle>
        {isEdit
          ? "Could not update the equipment"
          : "Could not create the equipment"}
      </AlertTitle>
      <AlertDescription>{formError}</AlertDescription>
    </Alert>
  );
}

function EquipmentNameField({
  ids,
  name,
  setName,
  error,
}: {
  ids: EquipmentFieldIds;
  name: string;
  setName: (value: string) => void;
  error?: string;
}) {
  return (
    <FormField id={ids.name} label="Name" required error={error}>
      <Input
        id={ids.name}
        value={name}
        onChange={(event) => setName(event.target.value)}
        autoComplete="off"
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${ids.name}-error` : undefined}
      />
    </FormField>
  );
}

function EquipmentClassificationFields({
  ids,
  category,
  setCategory,
  trackingMode,
  setTrackingMode,
  isEdit,
}: {
  ids: EquipmentFieldIds;
  category: EquipmentCategoryValue;
  setCategory: (value: EquipmentCategoryValue) => void;
  trackingMode: TrackingModeValue;
  setTrackingMode: (value: TrackingModeValue) => void;
  isEdit: boolean;
}) {
  return (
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
          onValueChange={(value) => setTrackingMode(value as TrackingModeValue)}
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
  );
}

function EquipmentUomField({
  ids,
  unitOfMeasure,
  setUnitOfMeasure,
  error,
}: {
  ids: EquipmentFieldIds;
  unitOfMeasure: string;
  setUnitOfMeasure: (value: string) => void;
  error?: string;
}) {
  return (
    <FormField
      id={ids.uom}
      label="Unit of measure"
      required
      hint="An uppercase token such as UNIT, ROUND, MAGAZINE, KG or L."
      error={error}
    >
      <SuggestionCombobox
        id={ids.uom}
        value={unitOfMeasure}
        suggestions={UOM_SUGGESTIONS}
        onChange={setUnitOfMeasure}
        autoComplete="off"
        spellCheck={false}
        className="font-mono uppercase"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${ids.uom}-error` : `${ids.uom}-hint`}
      />
    </FormField>
  );
}

function ActiveEquipmentField({
  ids,
  isActive,
  setIsActive,
}: {
  ids: EquipmentFieldIds;
  isActive: boolean;
  setIsActive: (value: boolean) => void;
}) {
  return (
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
  );
}

function EquipmentDialogFooter({
  pending,
  isEdit,
}: {
  pending: boolean;
  isEdit: boolean;
}) {
  const submitLabel = pending
    ? "Saving…"
    : isEdit
      ? "Save changes"
      : "Create equipment";
  return (
    <DialogFooter>
      <DialogClose asChild>
        <Button type="button" variant="outline" disabled={pending}>
          Cancel
        </Button>
      </DialogClose>
      <Button type="submit" disabled={pending}>
        {submitLabel}
      </Button>
    </DialogFooter>
  );
}

/**
 * Create or edit a catalog entry. Tracking mode is fixed after creation
 * because changing it would reinterpret existing stock (LLD 03 DR-3).
 */
export function EquipmentFormDialog({ equipment }: EquipmentFormDialogProps) {
  const uid = useId();
  const ids = equipmentFieldIds(uid);
  const isEdit = equipment !== undefined;
  const form = useEquipmentForm(equipment, ids);

  return (
    <Dialog open={form.open} onOpenChange={form.handleOpenChange}>
      <EquipmentDialogTrigger equipment={equipment} />
      <DialogContent
        showCloseButton={!form.pending}
        className="sm:max-w-lg"
        aria-describedby={`${uid}-description`}
      >
        <EquipmentDialogHeader equipment={equipment} uid={uid} />

        <form onSubmit={form.handleSubmit} noValidate className="space-y-4">
          <EquipmentFormAlert formError={form.formError} isEdit={isEdit} />

          <EquipmentNameField
            ids={ids}
            name={form.name}
            setName={form.setName}
            error={form.errors.name}
          />

          <EquipmentClassificationFields
            ids={ids}
            category={form.category}
            setCategory={form.setCategory}
            trackingMode={form.trackingMode}
            setTrackingMode={form.setTrackingMode}
            isEdit={isEdit}
          />

          <EquipmentUomField
            ids={ids}
            unitOfMeasure={form.unitOfMeasure}
            setUnitOfMeasure={form.setUnitOfMeasure}
            error={form.errors.unitOfMeasure}
          />

          {isEdit ? (
            <ActiveEquipmentField
              ids={ids}
              isActive={form.isActive}
              setIsActive={form.setIsActive}
            />
          ) : null}

          <EquipmentDialogFooter pending={form.pending} isEdit={isEdit} />
        </form>
      </DialogContent>
    </Dialog>
  );
}
