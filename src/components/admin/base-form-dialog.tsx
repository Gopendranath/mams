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
  ApiRequestError,
  conflictField,
  errorMessage,
  fieldErrors,
  requestJson,
} from "./client-api";
import {
  baseCreateFormSchema,
  baseEditFormSchema,
  firstErrorField,
  toFieldErrors,
} from "./form-schemas";
import { FormField } from "./form-field";
import type { BaseView, FieldErrors } from "./types";

type BaseFormDialogProps = {
  base?: BaseView;
};

type BaseFieldIds = {
  code: string;
  name: string;
  active: string;
};

function baseFieldIds(uid: string): BaseFieldIds {
  return {
    code: `${uid}-code`,
    name: `${uid}-name`,
    active: `${uid}-active`,
  };
}

function focusFirstError(
  errors: FieldErrors,
  order: readonly (keyof BaseFieldIds)[],
  ids: BaseFieldIds,
) {
  const first = firstErrorField(errors, order);
  if (first) document.getElementById(ids[first as keyof BaseFieldIds])?.focus();
}

function changedBaseFields(
  data: { name: string; isActive: boolean },
  base: BaseView,
): { name?: string; isActive?: boolean } {
  const payload: { name?: string; isActive?: boolean } = {};
  if (data.name !== base.name) payload.name = data.name;
  if (data.isActive !== base.isActive) payload.isActive = data.isActive;
  return payload;
}

function serverFieldErrors(
  error: unknown,
  conflictMessage: string,
): { message: string; fields: FieldErrors } {
  const details = error instanceof ApiRequestError ? error.details : undefined;
  const fields = fieldErrors(details);
  const conflict = conflictField(details);
  if (conflict && !fields[conflict]) fields[conflict] = conflictMessage;
  return { message: errorMessage(error), fields };
}

function useBaseForm(base: BaseView | undefined, ids: BaseFieldIds) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [code, setCode] = useState(base?.code ?? "");
  const [name, setName] = useState(base?.name ?? "");
  const [isActive, setIsActive] = useState(base?.isActive ?? true);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);

  function reset() {
    setCode(base?.code ?? "");
    setName(base?.name ?? "");
    setIsActive(base?.isActive ?? true);
    setErrors({});
    setFormError(null);
  }

  function handleOpenChange(next: boolean) {
    if (pending) return;
    setOpen(next);
    if (!next) reset();
  }

  async function submitEdit(baseToEdit: BaseView): Promise<boolean> {
    const parsed = baseEditFormSchema.safeParse({ name, isActive });
    if (!parsed.success) {
      const next = toFieldErrors(parsed.error);
      setErrors(next);
      focusFirstError(next, ["name"], ids);
      return false;
    }

    const payload = changedBaseFields(parsed.data, baseToEdit);
    if (Object.keys(payload).length === 0) {
      toast.info("No changes to save.");
      return false;
    }

    setPending(true);
    try {
      await requestJson(`/api/v1/bases/${baseToEdit.id}`, "PATCH", payload);
      toast.success(`Base ${parsed.data.name} updated.`);
      return true;
    } catch (error) {
      setFormError(errorMessage(error));
      return false;
    } finally {
      setPending(false);
    }
  }

  async function submitCreate(): Promise<boolean> {
    const parsed = baseCreateFormSchema.safeParse({ code, name });
    if (!parsed.success) {
      const next = toFieldErrors(parsed.error);
      setErrors(next);
      focusFirstError(next, ["code", "name"], ids);
      return false;
    }

    setPending(true);
    try {
      await requestJson("/api/v1/bases", "POST", parsed.data);
      toast.success(`Base ${parsed.data.name} created.`);
      return true;
    } catch (error) {
      const { message, fields } = serverFieldErrors(
        error,
        "This code is already in use.",
      );
      setFormError(message);
      setErrors(fields);
      if (fields.code) document.getElementById(ids.code)?.focus();
      return false;
    } finally {
      setPending(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    const saved = base ? await submitEdit(base) : await submitCreate();
    if (!saved) return;
    setOpen(false);
    if (!base) reset();
    router.refresh();
  }

  return {
    open,
    handleOpenChange,
    pending,
    code,
    setCode,
    name,
    setName,
    isActive,
    setIsActive,
    errors,
    formError,
    handleSubmit,
  };
}

function BaseDialogTrigger({ base }: { base?: BaseView }) {
  if (!base) {
    return (
      <DialogTrigger asChild>
        <Button>
          <Plus aria-hidden="true" />
          Create base
        </Button>
      </DialogTrigger>
    );
  }
  return (
    <DialogTrigger asChild>
      <Button variant="ghost" size="sm" aria-label={`Edit ${base.name}`}>
        <Pencil aria-hidden="true" />
        Edit
      </Button>
    </DialogTrigger>
  );
}

function BaseFormAlert({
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
        {isEdit ? "Could not update the base" : "Could not create the base"}
      </AlertTitle>
      <AlertDescription>{formError}</AlertDescription>
    </Alert>
  );
}

function BaseCodeField({
  base,
  ids,
  code,
  setCode,
  error,
}: {
  base?: BaseView;
  ids: BaseFieldIds;
  code: string;
  setCode: (value: string) => void;
  error?: string;
}) {
  if (base) {
    return (
      <div className="space-y-1.5">
        <span className="text-label font-semibold text-ink-secondary">
          Code
        </span>
        <p className="rounded-md border border-line bg-surface-sunken/60 px-3 py-2 font-mono text-mono text-ink">
          {base.code}
        </p>
      </div>
    );
  }
  return (
    <FormField
      id={ids.code}
      label="Code"
      required
      hint="2–16 letters, digits or hyphens; starts with a letter."
      error={error}
    >
      <Input
        id={ids.code}
        value={code}
        onChange={(event) => setCode(event.target.value)}
        autoComplete="off"
        spellCheck={false}
        className="font-mono uppercase"
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${ids.code}-error` : `${ids.code}-hint`}
      />
    </FormField>
  );
}

function ActiveBaseField({
  ids,
  isActive,
  setIsActive,
}: {
  ids: BaseFieldIds;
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
        <span className="font-medium text-ink">Active base</span>
        <span className="block text-xs text-ink-muted">
          Inactive bases keep their records but accept no new documents.
        </span>
      </label>
    </div>
  );
}

function BaseDialogFooter({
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
      : "Create base";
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
 * Create or edit a base. The code is the immutable business key; lifecycle is
 * the `isActive` flag, never a delete (LLD 03 DR-1, DR-4).
 */
export function BaseFormDialog({ base }: BaseFormDialogProps) {
  const uid = useId();
  const ids = baseFieldIds(uid);
  const isEdit = base !== undefined;
  const form = useBaseForm(base, ids);

  return (
    <Dialog open={form.open} onOpenChange={form.handleOpenChange}>
      <BaseDialogTrigger base={base} />
      <DialogContent
        showCloseButton={!form.pending}
        className="sm:max-w-md"
        aria-describedby={`${uid}-description`}
      >
        <DialogHeader>
          <DialogTitle className="font-normal text-headline">
            {isEdit ? `Edit ${base.code}` : "Create base"}
          </DialogTitle>
          <DialogDescription id={`${uid}-description`}>
            {isEdit
              ? "The code is permanent. Deactivating keeps history and blocks new work at this base."
              : "The code is the permanent business key. It is stored uppercase."}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={form.handleSubmit} noValidate className="space-y-4">
          <BaseFormAlert formError={form.formError} isEdit={isEdit} />

          <BaseCodeField
            base={base}
            ids={ids}
            code={form.code}
            setCode={form.setCode}
            error={form.errors.code}
          />

          <FormField
            id={ids.name}
            label="Name"
            required
            error={form.errors.name}
          >
            <Input
              id={ids.name}
              value={form.name}
              onChange={(event) => form.setName(event.target.value)}
              autoComplete="organization"
              aria-invalid={Boolean(form.errors.name)}
              aria-describedby={
                form.errors.name ? `${ids.name}-error` : undefined
              }
            />
          </FormField>

          {isEdit ? (
            <ActiveBaseField
              ids={ids}
              isActive={form.isActive}
              setIsActive={form.setIsActive}
            />
          ) : null}

          <BaseDialogFooter pending={form.pending} isEdit={isEdit} />
        </form>
      </DialogContent>
    </Dialog>
  );
}
