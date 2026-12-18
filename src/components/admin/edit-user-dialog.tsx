"use client";

import { Pencil } from "lucide-react";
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
import { roleLabel, type Role } from "@/lib/roles";
import {
  ApiRequestError,
  conflictField,
  errorMessage,
  fieldErrors,
  requestJson,
} from "./client-api";
import {
  editUserFormSchema,
  firstErrorField,
  roleValues,
  toFieldErrors,
} from "./form-schemas";
import { FormField } from "./form-field";
import type { FieldErrors, UserView } from "./types";

type EditUserDialogProps = {
  user: UserView;
  currentUserId: string;
};

/** Role and status edits; sessions of the target are revoked server-side. */
export function EditUserDialog({ user, currentUserId }: EditUserDialogProps) {
  const router = useRouter();
  const uid = useId();
  const ids = {
    name: `${uid}-name`,
    role: `${uid}-role`,
    active: `${uid}-active`,
  };
  const isSelf = user.id === currentUserId;

  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [name, setName] = useState(user.name);
  const [role, setRole] = useState<Role>(user.role);
  const [isActive, setIsActive] = useState(user.isActive);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);

  function reset() {
    setName(user.name);
    setRole(user.role);
    setIsActive(user.isActive);
    setErrors({});
    setFormError(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = editUserFormSchema.safeParse({ name, role, isActive });
    if (!parsed.success) {
      const next = toFieldErrors(parsed.error);
      setErrors(next);
      const first = firstErrorField(next, ["name"]);
      if (first) document.getElementById(ids.name)?.focus();
      return;
    }

    const payload: { name?: string; role?: Role; isActive?: boolean } = {};
    if (parsed.data.name !== user.name) payload.name = parsed.data.name;
    if (!isSelf) {
      if (parsed.data.role !== user.role) payload.role = parsed.data.role;
      if (parsed.data.isActive !== user.isActive) {
        payload.isActive = parsed.data.isActive;
      }
    }

    if (Object.keys(payload).length === 0) {
      toast.info("No changes to save.");
      return;
    }

    setPending(true);
    setFormError(null);
    try {
      await requestJson(`/api/v1/users/${user.id}`, "PATCH", payload);
      toast.success(`User ${parsed.data.name} updated.`);
      setOpen(false);
      router.refresh();
    } catch (error) {
      const details =
        error instanceof ApiRequestError ? error.details : undefined;
      setFormError(errorMessage(error));
      const next = fieldErrors(details);
      const conflict = conflictField(details);
      if (conflict && !next[conflict]) {
        next[conflict] = "This value is already in use.";
      }
      setErrors(next);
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
        <Button variant="ghost" size="sm" aria-label={`Edit ${user.name}`}>
          <Pencil aria-hidden="true" />
          Edit
        </Button>
      </DialogTrigger>
      <DialogContent
        showCloseButton={!pending}
        className="sm:max-w-md"
        aria-describedby={`${uid}-description`}
      >
        <DialogHeader>
          <DialogTitle className="font-normal text-headline">
            Edit {user.name}
          </DialogTitle>
          <DialogDescription id={`${uid}-description`}>
            {user.email}. Role and status changes revoke this user&apos;s
            sessions immediately.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          {formError ? (
            <Alert variant="destructive">
              <AlertTitle>Could not update the user</AlertTitle>
              <AlertDescription>{formError}</AlertDescription>
            </Alert>
          ) : null}

          <FormField id={ids.name} label="Name" required error={errors.name}>
            <Input
              id={ids.name}
              value={name}
              onChange={(event) => setName(event.target.value)}
              autoComplete="name"
              aria-invalid={Boolean(errors.name)}
              aria-describedby={errors.name ? `${ids.name}-error` : undefined}
            />
          </FormField>

          <FormField
            id={ids.role}
            label="Role"
            hint={
              isSelf
                ? "You cannot change your own role."
                : "One role per user; base scope narrows it."
            }
          >
            <Select
              value={role}
              onValueChange={(value) => setRole(value as Role)}
              disabled={isSelf}
            >
              <SelectTrigger id={ids.role} className="h-9 w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {roleValues.map((value) => (
                  <SelectItem key={value} value={value}>
                    {roleLabel(value)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>

          <div className="flex items-start gap-2.5 rounded-md border border-line px-3 py-2.5">
            <input
              id={ids.active}
              type="checkbox"
              checked={isActive}
              disabled={isSelf}
              onChange={(event) => setIsActive(event.target.checked)}
              className="mt-0.5 size-4 accent-field"
            />
            <label htmlFor={ids.active} className="min-w-0 text-sm">
              <span className="font-medium text-ink">Active account</span>
              <span className="block text-xs text-ink-muted">
                {isSelf
                  ? "You cannot deactivate your own account."
                  : "Inactive users keep their history but cannot sign in."}
              </span>
            </label>
          </div>

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={pending}>
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : "Save changes"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
