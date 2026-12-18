"use client";

import { KeyRound } from "lucide-react";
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
import { BaseGrantList } from "./base-grant-list";
import { useBaseOptions } from "./base-options-provider";
import {
  ApiRequestError,
  errorMessage,
  extraErrorLines,
  requestJson,
} from "./client-api";
import type { UserView } from "./types";

type BaseAccessDialogProps = {
  user: UserView;
  currentUserId: string;
};

/**
 * Replaces the full grant set (`PUT /users/{id}/base-access`). Unlisted grants
 * are revoked; any real change revokes the target's sessions server-side.
 */
export function BaseAccessDialog({
  user,
  currentUserId,
}: BaseAccessDialogProps) {
  const router = useRouter();
  const bases = useBaseOptions();
  const uid = useId();
  const isSelf = user.id === currentUserId;

  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [selected, setSelected] = useState<string[]>(user.baseIds);
  const [formError, setFormError] = useState<string | null>(null);
  const [extraLines, setExtraLines] = useState<string[]>([]);

  function reset() {
    setSelected(user.baseIds);
    setFormError(null);
    setExtraLines([]);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSelf) return;

    setPending(true);
    setFormError(null);
    setExtraLines([]);
    try {
      await requestJson(`/api/v1/users/${user.id}/base-access`, "PUT", {
        baseIds: selected,
      });
      toast.success(`Base access for ${user.name} updated.`);
      setOpen(false);
      router.refresh();
    } catch (error) {
      const details =
        error instanceof ApiRequestError ? error.details : undefined;
      setFormError(errorMessage(error));
      setExtraLines(extraErrorLines(details));
    } finally {
      setPending(false);
    }
  }

  const grantedBaseIds = new Set(user.baseIds);
  const unchanged =
    selected.length === user.baseIds.length &&
    selected.every((id) => grantedBaseIds.has(id));

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (pending) return;
        setOpen(next);
        if (!next) reset();
        else setSelected(user.baseIds);
      }}
    >
      <DialogTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          aria-label={`Manage base access for ${user.name}`}
        >
          <KeyRound aria-hidden="true" />
          Access
        </Button>
      </DialogTrigger>
      <DialogContent
        showCloseButton={!pending}
        className="sm:max-w-lg"
        aria-describedby={`${uid}-description`}
      >
        <DialogHeader>
          <DialogTitle className="font-normal text-headline">
            Base access
          </DialogTitle>
          <DialogDescription id={`${uid}-description`}>
            {user.name} · {user.email}. Saving replaces the full set: unlisted
            bases are revoked.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {formError ? (
            <Alert variant="destructive">
              <AlertTitle>Could not update base access</AlertTitle>
              <AlertDescription>
                <p>{formError}</p>
                {extraLines.map((line) => (
                  <p key={line}>{line}</p>
                ))}
              </AlertDescription>
            </Alert>
          ) : null}

          <BaseGrantList
            bases={bases}
            selected={selected}
            onChange={setSelected}
            disabled={isSelf || pending}
            hint={
              isSelf
                ? "You cannot change your own base access."
                : user.role === "ADMIN"
                  ? "Admins already have every base. Grants are recorded but inert."
                  : "Only these bases are visible to the user."
            }
          />

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={pending}>
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" disabled={pending || isSelf || unchanged}>
              {pending ? "Saving…" : "Save access"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
