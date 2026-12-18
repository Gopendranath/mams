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

/**
 * Create or edit a base. The code is the immutable business key; lifecycle is
 * the `isActive` flag, never a delete (LLD 03 DR-1, DR-4).
 */
export function BaseFormDialog({ base }: BaseFormDialogProps) {
  const router = useRouter();
  const uid = useId();
  const isEdit = base !== undefined;
  const ids = {
    code: `${uid}-code`,
    name: `${uid}-name`,
    active: `${uid}-active`,
  };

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

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    if (base) {
      const parsed = baseEditFormSchema.safeParse({ name, isActive });
      if (!parsed.success) {
        const next = toFieldErrors(parsed.error);
        setErrors(next);
        const first = firstErrorField(next, ["name"]);
        if (first) document.getElementById(ids.name)?.focus();
        return;
      }

      const payload: { name?: string; isActive?: boolean } = {};
      if (parsed.data.name !== base.name) payload.name = parsed.data.name;
      if (parsed.data.isActive !== base.isActive) {
        payload.isActive = parsed.data.isActive;
      }
      if (Object.keys(payload).length === 0) {
        toast.info("No changes to save.");
        return;
      }

      setPending(true);
      try {
        await requestJson(`/api/v1/bases/${base.id}`, "PATCH", payload);
        toast.success(`Base ${parsed.data.name} updated.`);
        setOpen(false);
        router.refresh();
      } catch (error) {
        setFormError(errorMessage(error));
      } finally {
        setPending(false);
      }
      return;
    }

    const parsed = baseCreateFormSchema.safeParse({ code, name });
    if (!parsed.success) {
      const next = toFieldErrors(parsed.error);
      setErrors(next);
      const first = firstErrorField(next, ["code", "name"]);
      if (first) {
        document.getElementById(ids[first as "code" | "name"])?.focus();
      }
      return;
    }

    setPending(true);
    try {
      await requestJson("/api/v1/bases", "POST", parsed.data);
      toast.success(`Base ${parsed.data.name} created.`);
      setOpen(false);
      reset();
      router.refresh();
    } catch (error) {
      const details =
        error instanceof ApiRequestError ? error.details : undefined;
      setFormError(errorMessage(error));
      const next = fieldErrors(details);
      const conflict = conflictField(details);
      if (conflict && !next[conflict]) {
        next[conflict] = "This code is already in use.";
      }
      setErrors(next);
      if (next.code) document.getElementById(ids.code)?.focus();
    } finally {
      setPending(false);
    }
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
        {isEdit ? (
          <Button variant="ghost" size="sm" aria-label={`Edit ${base.name}`}>
            <Pencil aria-hidden="true" />
            Edit
          </Button>
        ) : (
          <Button>
            <Plus aria-hidden="true" />
            Create base
          </Button>
        )}
      </DialogTrigger>
      <DialogContent
        showCloseButton={!pending}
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

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          {formError ? (
            <Alert variant="destructive">
              <AlertTitle>
                {isEdit
                  ? "Could not update the base"
                  : "Could not create the base"}
              </AlertTitle>
              <AlertDescription>{formError}</AlertDescription>
            </Alert>
          ) : null}

          {isEdit ? (
            <div className="space-y-1.5">
              <span className="text-label font-semibold text-ink-secondary">
                Code
              </span>
              <p className="rounded-md border border-line bg-surface-sunken/60 px-3 py-2 font-mono text-mono text-ink">
                {base.code}
              </p>
            </div>
          ) : (
            <FormField
              id={ids.code}
              label="Code"
              required
              hint="2–16 letters, digits or hyphens; starts with a letter."
              error={errors.code}
            >
              <Input
                id={ids.code}
                value={code}
                onChange={(event) => setCode(event.target.value)}
                autoComplete="off"
                spellCheck={false}
                className="font-mono uppercase"
                aria-invalid={Boolean(errors.code)}
                aria-describedby={
                  errors.code ? `${ids.code}-error` : `${ids.code}-hint`
                }
              />
            </FormField>
          )}

          <FormField id={ids.name} label="Name" required error={errors.name}>
            <Input
              id={ids.name}
              value={name}
              onChange={(event) => setName(event.target.value)}
              autoComplete="organization"
              aria-invalid={Boolean(errors.name)}
              aria-describedby={errors.name ? `${ids.name}-error` : undefined}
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
                <span className="font-medium text-ink">Active base</span>
                <span className="block text-xs text-ink-muted">
                  Inactive bases keep their records but accept no new documents.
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
              {pending ? "Saving…" : isEdit ? "Save changes" : "Create base"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
