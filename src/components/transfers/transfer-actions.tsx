"use client";

import { Ban, PackageCheck, Pencil, Send, Undo2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  type TransferAction,
  TransferActionDialog,
} from "@/components/transfers/transfer-action-dialog";
import type { TransferDetailDto } from "@/server/modules/transfers/types";

/**
 * Contextual commands for one transfer. `allowedActions` is a server-computed
 * convenience (role permission + base scope + status); the API re-checks
 * everything, so hiding a button is never the control.
 */
export function TransferActions({ transfer }: { transfer: TransferDetailDto }) {
  const [action, setAction] = useState<TransferAction | null>(null);
  const allowed = new Set(transfer.allowedActions);

  return (
    <div className="flex flex-wrap items-center gap-2">
      {allowed.has("EDIT") ? (
        <Button asChild variant="outline">
          <Link href={`/transfers/${transfer.id}/edit`}>
            <Pencil aria-hidden="true" />
            Edit draft
          </Link>
        </Button>
      ) : null}

      {allowed.has("DISPATCH") ? (
        <Button
          type="button"
          onClick={() => setAction("DISPATCH")}
          className="bg-signal text-white hover:bg-signal/90 focus-visible:ring-signal/40"
        >
          <Send aria-hidden="true" />
          Dispatch
        </Button>
      ) : null}

      {allowed.has("RECEIVE") ? (
        <Button
          type="button"
          onClick={() => setAction("RECEIVE")}
          className="bg-signal text-white hover:bg-signal/90 focus-visible:ring-signal/40"
        >
          <PackageCheck aria-hidden="true" />
          Receive
        </Button>
      ) : null}

      {allowed.has("CANCEL") ? (
        <Button
          type="button"
          variant="outline"
          onClick={() => setAction("CANCEL")}
          className="text-danger hover:bg-danger-soft hover:text-danger"
        >
          <Ban aria-hidden="true" />
          Cancel draft
        </Button>
      ) : null}

      {allowed.has("REVERSE") ? (
        <Button
          type="button"
          variant="outline"
          onClick={() => setAction("REVERSE")}
          className="text-danger hover:bg-danger-soft hover:text-danger"
        >
          <Undo2 aria-hidden="true" />
          Reverse
        </Button>
      ) : null}

      {action ? (
        <TransferActionDialog
          action={action}
          transfer={transfer}
          onClose={() => setAction(null)}
        />
      ) : null}
    </div>
  );
}
