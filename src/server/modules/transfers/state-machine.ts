import type { AllowedAction, TransferStatus } from "./types";

/**
 * The complete lifecycle graph (LLD 06 §5.1, HLD 5.5). Every command must
 * match one of these edges; terminal states have no outgoing edge.
 */
export const TRANSFER_TRANSITIONS: Record<
  TransferStatus,
  readonly TransferStatus[]
> = {
  DRAFT: ["DISPATCHED", "CANCELLED"],
  DISPATCHED: ["RECEIVED", "REVERSED"],
  RECEIVED: [],
  CANCELLED: [],
  REVERSED: [],
};

/** Command-to-edge map, shared by the service and the UI action hints. */
export const COMMAND_TRANSITIONS = {
  dispatch: { from: "DRAFT", to: "DISPATCHED" },
  cancel: { from: "DRAFT", to: "CANCELLED" },
  receive: { from: "DISPATCHED", to: "RECEIVED" },
  reverse: { from: "DISPATCHED", to: "REVERSED" },
} as const satisfies Record<
  string,
  { from: TransferStatus; to: TransferStatus }
>;

export type TransferCommand = keyof typeof COMMAND_TRANSITIONS;

export function canTransition(
  from: TransferStatus,
  to: TransferStatus,
): boolean {
  return TRANSFER_TRANSITIONS[from].includes(to);
}

/** Whether the status admits the command's edge at all. */
export function canRunCommand(
  status: TransferStatus,
  command: TransferCommand,
): boolean {
  const edge = COMMAND_TRANSITIONS[command];
  return status === edge.from && canTransition(edge.from, edge.to);
}

const COMMAND_ACTIONS: Record<TransferCommand, AllowedAction> = {
  dispatch: "DISPATCH",
  cancel: "CANCEL",
  receive: "RECEIVE",
  reverse: "REVERSE",
};

/**
 * Actions to advertise on a detail DTO. `permitted` already folds the
 * caller's role permissions and base scope; this function only adds the
 * status dimension. It is a UI convenience, never enforcement (LLD 06 §9).
 */
export function allowedActions(
  status: TransferStatus,
  permitted: Partial<Record<TransferCommand | "edit", boolean>>,
): AllowedAction[] {
  const actions: AllowedAction[] = [];
  if (status === "DRAFT" && permitted.edit === true) actions.push("EDIT");
  for (const command of Object.keys(COMMAND_TRANSITIONS) as TransferCommand[]) {
    if (permitted[command] === true && canRunCommand(status, command)) {
      actions.push(COMMAND_ACTIONS[command]);
    }
  }
  return actions;
}
