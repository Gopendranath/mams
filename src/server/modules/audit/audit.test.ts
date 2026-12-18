import { beforeEach, describe, expect, it } from "vitest";
import {
  AUDIT_EVENT_CATALOG,
  AUDIT_ACTIONS,
  AUDIT_ENTITY_TYPES,
  type AuditContext,
} from "./audit.types";
import {
  AuditSnapshotError,
  getSnapshotTruncationCount,
  resetSnapshotTruncationCount,
  sanitizeSnapshot,
} from "./audit.redact";
import { buildAuditEvent } from "./audit.service";

const CONTEXT: AuditContext = {
  actorId: "user_1",
  correlationId: "req_0123456789abcdef0123456789abcdef",
  ipAddress: "203.0.113.7",
  userAgent: "Mozilla/5.0 (test)",
};

describe("audit event catalog", () => {
  it("covers exactly the AuditAction union", () => {
    expect(Object.keys(AUDIT_EVENT_CATALOG).sort()).toEqual(
      [...AUDIT_ACTIONS].sort(),
    );
    expect(AUDIT_ACTIONS).toHaveLength(23);
  });

  it("maps every action to a declared entity type", () => {
    for (const entityType of Object.values(AUDIT_EVENT_CATALOG)) {
      expect(AUDIT_ENTITY_TYPES).toContain(entityType);
    }
    expect(AUDIT_ENTITY_TYPES).toHaveLength(10);
  });
});

describe("buildAuditEvent", () => {
  it("copies the request context and the named event fields", () => {
    const event = buildAuditEvent(CONTEXT, {
      action: "TRANSFER_RECEIVED",
      entityType: "TRANSFER",
      entityId: "transfer_1",
      baseId: "base_1",
      before: { status: "DISPATCHED" },
      after: { status: "RECEIVED", receivedAt: "2026-12-18T09:14:03Z" },
    });

    expect(event).toEqual({
      actorId: "user_1",
      action: "TRANSFER_RECEIVED",
      entityType: "TRANSFER",
      entityId: "transfer_1",
      baseId: "base_1",
      before: { status: "DISPATCHED" },
      after: { status: "RECEIVED", receivedAt: "2026-12-18T09:14:03Z" },
      correlationId: "req_0123456789abcdef0123456789abcdef",
      ipAddress: "203.0.113.7",
      userAgent: "Mozilla/5.0 (test)",
    });
  });

  it("keeps a null actor and null optional context for system jobs", () => {
    const event = buildAuditEvent(
      { ...CONTEXT, actorId: null, ipAddress: null, userAgent: null },
      {
        action: "RECONCILIATION_RUN",
        entityType: "RECONCILIATION",
        entityId: "run_1",
        baseId: null,
        before: null,
        after: { trigger: "SCHEDULED", driftCount: 0, repairedCount: 0 },
      },
    );
    expect(event.actorId).toBeNull();
    expect(event.ipAddress).toBeNull();
    expect(event.userAgent).toBeNull();
  });
});

describe("sanitizeSnapshot", () => {
  beforeEach(() => {
    resetSnapshotTruncationCount();
  });

  it("redacts deny-listed keys at any depth, on normalized names", () => {
    const snapshot = sanitizeSnapshot({
      email: "clerk@example.test",
      passwordHash: "hash",
      nested: {
        token: "t",
        authorization: "Bearer x",
        cookie: "c",
        keep: 1,
        deeper: [{ apiKey: "k", session_token: "s" }],
      },
      "set-cookie": "s",
      idempotency_key: "idem",
      credential: { privateKey: "pem" },
    });

    expect(snapshot).toEqual({
      email: "clerk@example.test",
      passwordHash: "[REDACTED]",
      nested: {
        token: "[REDACTED]",
        authorization: "[REDACTED]",
        cookie: "[REDACTED]",
        keep: 1,
        deeper: [{ apiKey: "[REDACTED]", session_token: "[REDACTED]" }],
      },
      "set-cookie": "[REDACTED]",
      idempotency_key: "[REDACTED]",
      credential: "[REDACTED]",
    });
    expect(JSON.stringify(snapshot)).not.toContain("Bearer x");
  });

  it("truncates long strings with a marker", () => {
    const snapshot = sanitizeSnapshot({ text: "x".repeat(3000) });
    const text = snapshot.text as string;
    expect(text.length).toBe(2048 + "…[TRUNCATED]".length);
    expect(text.endsWith("…[TRUNCATED]")).toBe(true);
    expect(getSnapshotTruncationCount()).toBe(1);
  });

  it("bounds arrays at 100 items plus an omission marker", () => {
    const snapshot = sanitizeSnapshot({
      items: Array.from({ length: 500 }, (_, index) => index),
    });
    const items = snapshot.items as unknown[];
    expect(items).toHaveLength(101);
    expect(items[0]).toBe(0);
    expect(items[100]).toBe("[OMITTED 400 ITEMS]");
    expect(getSnapshotTruncationCount()).toBe(1);
  });

  it("bounds nesting depth", () => {
    let deep: Record<string, unknown> = { leaf: true };
    for (let index = 0; index < 12; index += 1) deep = { child: deep };
    const snapshot = sanitizeSnapshot(deep);
    expect(JSON.stringify(snapshot)).toContain("[TRUNCATED]");
    expect(getSnapshotTruncationCount()).toBe(1);
  });

  it("falls back to a size stub above 8 KiB and counts the event", () => {
    const wide: Record<string, string> = {};
    for (let index = 0; index < 10; index += 1) {
      wide[`field_${index}`] = "y".repeat(2000);
    }
    const snapshot = sanitizeSnapshot(wide);
    expect(snapshot._truncated).toBe(true);
    expect(typeof snapshot._bytes).toBe("number");
    expect(snapshot._bytes as number).toBeGreaterThan(8192);
    expect(snapshot._keys).toContain("field_0");
    expect(
      Buffer.byteLength(JSON.stringify(snapshot), "utf8"),
    ).toBeLessThanOrEqual(8192);
    expect(getSnapshotTruncationCount()).toBe(1);
  });

  it("rejects non-object snapshots", () => {
    expect(() => sanitizeSnapshot([1, 2])).toThrowError(AuditSnapshotError);
    expect(() => sanitizeSnapshot("text")).toThrowError(AuditSnapshotError);
    expect(() => sanitizeSnapshot(null)).toThrowError(AuditSnapshotError);
  });

  it("rejects values JSON cannot represent", () => {
    expect(() => sanitizeSnapshot({ big: BigInt(1) })).toThrowError(
      AuditSnapshotError,
    );
    expect(() => sanitizeSnapshot({ fn: () => 1 })).toThrowError(
      AuditSnapshotError,
    );
  });

  it("serializes an empty object as a valid snapshot", () => {
    expect(sanitizeSnapshot({})).toEqual({});
  });
});
