"use client";

import { Eye, EyeOff, Plus } from "lucide-react";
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
import { BaseGrantList } from "./base-grant-list";
import { useBaseOptions } from "./base-options-provider";
import {
  ApiRequestError,
  conflictField,
  errorMessage,
  extraErrorLines,
  fieldErrors,
  requestJson,
} from "./client-api";
import {
  createUserFormSchema,
  firstErrorField,
  roleValues,
  toFieldErrors,
} from "./form-schemas";
import { FormField } from "./form-field";
import type { FieldErrors } from "./types";

/** Admin-only account provisioning (LLD 02 §5.4, §7). */
export function CreateUserDialog() {
  const router = useRouter();
  const bases = useBaseOptions();
  const uid = useId();
  const ids = {
    name: `${uid}-name`,
    email: `${uid}-email`,
    password: `${uid}-password`,
    role: `${uid}-role`,
  };

  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<Role>("LOGISTICS_OFFICER");
  const [baseIds, setBaseIds] = useState<string[]>([]);
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [extraLines, setExtraLines] = useState<string[]>([]);

  function reset() {
    setName("");
    setEmail("");
    setPassword("");
    setRole("LOGISTICS_OFFICER");
    setBaseIds([]);
    setShowPassword(false);
    setErrors({});
    setFormError(null);
    setExtraLines([]);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = createUserFormSchema.safeParse({
      name,
      email,
      password,
      role,
    });
    if (!parsed.success) {
      const next = toFieldErrors(parsed.error);
      setErrors(next);
      const first = firstErrorField(next, ["name", "email", "password"]);
      if (first) {
        document.getElementById(ids[first as keyof typeof ids])?.focus();
      }
      return;
    }

    setPending(true);
    setFormError(null);
    setExtraLines([]);
    try {
      await requestJson("/api/v1/users", "POST", {
        ...parsed.data,
        baseIds,
      });
      toast.success(`User ${parsed.data.name} created.`);
      setOpen(false);
      reset();
      router.refresh();
    } catch (error) {
      const details =
        error instanceof ApiRequestError ? error.details : undefined;
      setFormError(errorMessage(error));
      setExtraLines(extraErrorLines(details));
      const next = fieldErrors(details);
      const conflict = conflictField(details);
      if (conflict && !next[conflict]) {
        next[conflict] = "This value is already in use.";
      }
      setErrors(next);
      const first = firstErrorField(next, [
        "name",
        "email",
        "password",
        "role",
      ]);
      if (first) {
        document.getElementById(ids[first as keyof typeof ids])?.focus();
      }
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
        <Button>
          <Plus aria-hidden="true" />
          Create user
        </Button>
      </DialogTrigger>
      <DialogContent
        showCloseButton={!pending}
        className="sm:max-w-xl"
        aria-describedby={`${uid}-description`}
      >
        <DialogHeader>
          <DialogTitle className="font-normal text-headline">
            Create user
          </DialogTitle>
          <DialogDescription id={`${uid}-description`}>
            The account is active immediately. Base grants limit what a
            non-admin can see and do.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          {formError ? (
            <Alert variant="destructive">
              <AlertTitle>Could not create the user</AlertTitle>
              <AlertDescription>
                <p>{formError}</p>
                {extraLines.map((line) => (
                  <p key={line}>{line}</p>
                ))}
              </AlertDescription>
            </Alert>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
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
              id={ids.email}
              label="Email"
              required
              error={errors.email}
            >
              <Input
                id={ids.email}
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                autoComplete="email"
                aria-invalid={Boolean(errors.email)}
                aria-describedby={
                  errors.email ? `${ids.email}-error` : undefined
                }
              />
            </FormField>
          </div>

          <FormField
            id={ids.password}
            label="Initial password"
            required
            hint="12–128 characters. Share it out of band; it cannot be read back."
            error={errors.password}
          >
            <div className="relative">
              <Input
                id={ids.password}
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="new-password"
                className="pr-10"
                aria-invalid={Boolean(errors.password)}
                aria-describedby={
                  errors.password
                    ? `${ids.password}-error`
                    : `${ids.password}-hint`
                }
              />
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="absolute top-1/2 right-1 -translate-y-1/2"
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-pressed={showPassword}
                onClick={() => setShowPassword((visible) => !visible)}
              >
                {showPassword ? (
                  <EyeOff aria-hidden="true" />
                ) : (
                  <Eye aria-hidden="true" />
                )}
              </Button>
            </div>
          </FormField>

          <FormField
            id={ids.role}
            label="Role"
            hint="One role per user; base scope narrows it."
          >
            <Select
              value={role}
              onValueChange={(value) => setRole(value as Role)}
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

          <BaseGrantList
            bases={bases}
            selected={baseIds}
            onChange={setBaseIds}
            hint={
              role === "ADMIN"
                ? "Admins have every base. Grants are recorded but inert."
                : "The user sees and acts only within these bases."
            }
          />

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={pending}>
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" disabled={pending}>
              {pending ? "Creating…" : "Create user"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
