import { describe, expect, it } from "vitest";
import { canRunCommand, canTransition, allowedActions } from "./state-machine";
import type { TransferStatus } from "./types";

const STATUSES: TransferStatus[] = [
  "DRAFT",
  "DISPATCHED",
  "RECEIVED",
  "CANCELLED",
  "REVERSED",
];

describe("transfer state machine", () => {
  it("permits exactly the documented edges", () => {
    const edges = STATUSES.flatMap((from) =>
      STATUSES.filter((to) => canTransition(from, to)).map(
        (to) => `${from}->${to}`,
      ),
    );
    expect(edges).toEqual([
      "DRAFT->DISPATCHED",
      "DRAFT->CANCELLED",
      "DISPATCHED->RECEIVED",
      "DISPATCHED->REVERSED",
    ]);
  });

  it("leaves terminal states without an outgoing edge", () => {
    for (const terminal of ["RECEIVED", "CANCELLED", "REVERSED"] as const) {
      expect(STATUSES.some((to) => canTransition(terminal, to))).toBe(false);
    }
  });

  it("maps each command to its single edge", () => {
    expect(canRunCommand("DRAFT", "dispatch")).toBe(true);
    expect(canRunCommand("DRAFT", "cancel")).toBe(true);
    expect(canRunCommand("DISPATCHED", "receive")).toBe(true);
    expect(canRunCommand("DISPATCHED", "reverse")).toBe(true);
    expect(canRunCommand("DISPATCHED", "dispatch")).toBe(false);
    expect(canRunCommand("RECEIVED", "reverse")).toBe(false);
    expect(canRunCommand("CANCELLED", "cancel")).toBe(false);
  });

  it("advertises only actions allowed by status and permission", () => {
    const all = {
      edit: true,
      dispatch: true,
      cancel: true,
      receive: true,
      reverse: true,
    };
    expect(allowedActions("DRAFT", all)).toEqual([
      "EDIT",
      "DISPATCH",
      "CANCEL",
    ]);
    expect(allowedActions("DISPATCHED", all)).toEqual(["RECEIVE", "REVERSE"]);
    expect(allowedActions("DISPATCHED", { receive: true })).toEqual([
      "RECEIVE",
    ]);
    expect(allowedActions("RECEIVED", all)).toEqual([]);
    expect(allowedActions("DRAFT", { edit: false, dispatch: false })).toEqual(
      [],
    );
  });
});
