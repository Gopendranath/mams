import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Clock } from "@/lib/clock";
import { getDb, getSqlite } from "@/server/db";
import type { Tx } from "@/server/db/tx";
import { withTransaction } from "@/server/db/tx";
import {
  setupTestDatabase,
  teardownTestDatabase,
} from "../../../../tests/helpers/db";
import * as repository from "./audit.repository";
import {
  type NewAuditLog,
  findAuditLogPage,
  insertAuditLog,
} from "./audit.repository";
import { toAuditLogDto } from "./audit.mapper";
import type { AuditAction, AuditEvent, AuditQuery } from "./audit.types";
import { auditService, createAuditService } from "./audit.service";

const ACTOR = "user_auditor";
const OTHER_ACTOR = "user_other_auditor";
const BASE_A = "base_audit_a";
const BASE_B = "base_audit_b";

let sequence = 0;

/** Unique per call: audit rows outlive a test (append-only table). */
function unique(prefix: string): string {
  sequence += 1;
  return `${prefix}_${sequence}`;
}

function eventFixture(overrides: Partial<AuditEvent> = {}): AuditEvent {
  const entityId = overrides.entityId ?? unique("entity");
  return {
    actorId: ACTOR,
    action: "PURCHASE_CREATED",
    entityType: "PURCHASE",
    entityId,
    baseId: BASE_A,
    before: null,
    after: { status: "RECORDED", purchaseDate: "2026-12-18" },
    correlationId: `req_${entityId}`,
    ipAddress: "203.0.113.7",
    userAgent: "vitest",
    ...overrides,
  };
}

function seedRow(overrides: Partial<NewAuditLog> = {}): NewAuditLog {
  const entityId = overrides.entityId ?? unique("entity");
  return {
    id: unique("audit"),
    actorId: ACTOR,
    action: "PURCHASE_CREATED",
    entityType: "PURCHASE",
    entityId,
    baseId: BASE_A,
    beforeJson: null,
    afterJson: '{"status":"RECORDED"}',
    correlationId: `req_${entityId}`,
    ipAddress: null,
    userAgent: null,
    createdAt: "2026-12-10T10:00:00.000Z",
    ...overrides,
  };
}

function query(overrides: Partial<AuditQuery> = {}): AuditQuery {
  return { page: 1, pageSize: 25, order: "desc", ...overrides };
}

function countEntity(entityId: string): number {
  const row = getSqlite()
    .prepare("select count(*) as n from audit_logs where entity_id = ?")
    .get(entityId) as { n: number };
  return row.n;
}

function rawRow(entityId: string): Record<string, unknown> | undefined {
  return getSqlite()
    .prepare("select * from audit_logs where entity_id = ?")
    .get(entityId) as Record<string, unknown> | undefined;
}

function probeExists(id: string): boolean {
  return (
    getSqlite()
      .prepare("select 1 as present from test_probe where id = ?")
      .get(id) !== undefined
  );
}

function fixedClock(iso: string): Clock {
  return { now: () => new Date(iso) };
}

beforeAll(() => {
  setupTestDatabase();
  const sqlite = getSqlite();
  sqlite
    .prepare("INSERT INTO user (id, name, email) VALUES (?, ?, ?)")
    .run(ACTOR, "Auditor One", "auditor@example.test");
  sqlite
    .prepare("INSERT INTO user (id, name, email) VALUES (?, ?, ?)")
    .run(OTHER_ACTOR, "Auditor Two", "auditor2@example.test");
  const insertBase = sqlite.prepare(
    "INSERT INTO bases (id, code, name, is_active, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)",
  );
  const now = "2026-12-01T00:00:00.000Z";
  insertBase.run(BASE_A, "AUDA", "Audit Base A", now, now);
  insertBase.run(BASE_B, "AUDB", "Audit Base B", now, now);
});

afterAll(() => {
  teardownTestDatabase();
});

describe("AuditService.record (LLD 09 §8)", () => {
  it("commits the audit row with the business change", () => {
    const event = eventFixture();
    const probeId = unique("probe");
    withTransaction((tx) => {
      tx.run(
        sql`insert into test_probe (id, value) values (${probeId}, 'committed')`,
      );
      auditService.record(tx, event);
    });
    expect(probeExists(probeId)).toBe(true);
    expect(countEntity(event.entityId)).toBe(1);
  });

  it("leaves no audit row when the business change rolls back", () => {
    const event = eventFixture();
    expect(() =>
      withTransaction((tx) => {
        auditService.record(tx, event);
        throw new Error("business failure");
      }),
    ).toThrowError("business failure");
    expect(countEntity(event.entityId)).toBe(0);
  });

  it("rolls back business rows when the audit insert fails, as INTERNAL_ERROR", () => {
    const probeId = unique("probe");
    const event = eventFixture({ actorId: "user_missing" });
    let thrown: unknown;
    try {
      withTransaction((tx) => {
        tx.run(
          sql`insert into test_probe (id, value) values (${probeId}, 'rolled back')`,
        );
        auditService.record(tx, event);
      });
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toMatchObject({ code: "INTERNAL_ERROR" });
    expect(probeExists(probeId)).toBe(false);
    expect(countEntity(event.entityId)).toBe(0);
  });

  it("refuses to write outside a transaction", () => {
    expect(() =>
      auditService.record(getDb() as unknown as Tx, eventFixture()),
    ).toThrowError(/transaction/i);
  });

  it("writes createdAt from the injected clock", () => {
    const service = createAuditService({
      clock: fixedClock("2026-12-18T09:14:03.000Z"),
    });
    const event = eventFixture();
    withTransaction((tx) => service.record(tx, event));
    expect(rawRow(event.entityId)?.created_at).toBe("2026-12-18T09:14:03.000Z");
  });

  it("stores correlation id, normalized IP and a bounded user agent", () => {
    const event = eventFixture({
      correlationId: "req_known_correlation",
      ipAddress: "2001:DB8::1",
      userAgent: "u".repeat(600),
    });
    withTransaction((tx) => auditService.record(tx, event));
    const row = rawRow(event.entityId);
    expect(row?.correlation_id).toBe("req_known_correlation");
    expect(row?.ip_address).toBe("2001:db8::1");
    expect(String(row?.user_agent).length).toBe(512);
  });

  it("stores an unknown IP as null", () => {
    const event = eventFixture({ ipAddress: "not-an-ip" });
    withTransaction((tx) => auditService.record(tx, event));
    expect(rawRow(event.entityId)?.ip_address).toBeNull();
  });

  it("stores an empty user agent as null", () => {
    const event = eventFixture({ userAgent: "   " });
    withTransaction((tx) => auditService.record(tx, event));
    expect(rawRow(event.entityId)?.user_agent).toBeNull();
  });

  it("allows a null actor only for RECONCILIATION_RUN", () => {
    const event = eventFixture({
      actorId: null,
      action: "RECONCILIATION_RUN",
      entityType: "RECONCILIATION",
      baseId: null,
      after: { trigger: "SCHEDULED", driftCount: 0, repairedCount: 0 },
    });
    withTransaction((tx) => auditService.record(tx, event));
    expect(rawRow(event.entityId)?.actor_id).toBeNull();
  });

  it("stores redacted, bounded snapshots", () => {
    const event = eventFixture({
      before: {
        status: "DRAFT",
        passwordHash: "super-secret-hash",
        nested: { token: "raw-token" },
      },
      after: {
        status: "RECEIVED",
        note: "z".repeat(4000),
        items: Array.from({ length: 200 }, (_, index) => ({
          equipmentTypeId: `eq_${index}`,
          quantity: index,
        })),
      },
    });
    withTransaction((tx) => auditService.record(tx, event));
    const row = rawRow(event.entityId);
    expect(row?.before_json).not.toContain("super-secret-hash");
    expect(row?.before_json).not.toContain("raw-token");
    const before = JSON.parse(row?.before_json as string) as Record<
      string,
      unknown
    >;
    expect(before.passwordHash).toBe("[REDACTED]");
    expect(before.nested).toEqual({ token: "[REDACTED]" });
    const after = JSON.parse(row?.after_json as string) as {
      note: string;
      items: unknown[];
    };
    expect(after.items).toHaveLength(101);
    expect(after.note.endsWith("…[TRUNCATED]")).toBe(true);
  });

  const invalidEvents: Array<[string, Partial<AuditEvent>]> = [
    ["a null actor for a non-reconciliation action", { actorId: null }],
    ["both snapshots null", { before: null, after: null }],
    ["an empty correlation id", { correlationId: "" }],
    ["an entity type that contradicts the catalog", { entityType: "BASE" }],
    ["an action outside the union", { action: "NOT_AN_ACTION" as AuditAction }],
  ];

  for (const [label, override] of invalidEvents) {
    it(`rejects ${label}`, () => {
      const event = { ...eventFixture(), ...override };
      expect(() =>
        withTransaction((tx) => auditService.record(tx, event)),
      ).toThrow();
      expect(countEntity(event.entityId)).toBe(0);
    });
  }
});

describe("audit read repository (LLD 09 §7.1, §9)", () => {
  it("filters by base scope in SQL and hides global rows from Commanders", () => {
    const entityId = unique("scope");
    for (const baseId of [BASE_A, BASE_B, null]) {
      insertAuditLog(getDb(), seedRow({ entityId, baseId }));
    }

    const commander = findAuditLogPage(getDb(), query({ entityId }), {
      kind: "in",
      baseIds: [BASE_A],
    });
    expect(commander.total).toBe(1);
    expect(commander.rows.map((row) => row.baseId)).toEqual([BASE_A]);

    const admin = findAuditLogPage(getDb(), query({ entityId }), {
      kind: "all",
    });
    expect(admin.total).toBe(3);

    const empty = findAuditLogPage(getDb(), query({ entityId }), {
      kind: "in",
      baseIds: [],
    });
    expect(empty.total).toBe(0);
    expect(empty.rows).toEqual([]);
  });

  it("never widens scope through the baseId filter", () => {
    const entityId = unique("leak");
    insertAuditLog(getDb(), seedRow({ entityId, baseId: BASE_B }));
    const page = findAuditLogPage(
      getDb(),
      query({ entityId, baseId: BASE_B }),
      { kind: "in", baseIds: [BASE_A] },
    );
    expect(page.total).toBe(0);
    expect(page.rows).toEqual([]);
  });

  it("applies each filter and their combination", () => {
    const entityId = unique("filter");
    const rows = [
      seedRow({
        entityId,
        action: "PURCHASE_CREATED",
        actorId: ACTOR,
        baseId: BASE_A,
        createdAt: "2026-12-01T08:00:00.000Z",
      }),
      seedRow({
        entityId,
        action: "TRANSFER_RECEIVED",
        entityType: "TRANSFER",
        actorId: OTHER_ACTOR,
        baseId: BASE_B,
        createdAt: "2026-12-15T08:00:00.000Z",
      }),
      seedRow({
        entityId,
        action: "ADJUSTMENT_POSTED",
        entityType: "ADJUSTMENT",
        actorId: ACTOR,
        baseId: BASE_A,
        createdAt: "2026-12-31T23:59:59.000Z",
      }),
    ];
    for (const row of rows) insertAuditLog(getDb(), row);
    const [purchase, transfer, adjustment] = rows;

    const ids = (overrides: Partial<AuditQuery>): string[] =>
      findAuditLogPage(
        getDb(),
        query({ entityId, order: "asc", ...overrides }),
        { kind: "all" },
      ).rows.map((row) => row.id);

    expect(ids({ action: "PURCHASE_CREATED" })).toEqual([purchase?.id]);
    expect(ids({ entityType: "TRANSFER" })).toEqual([transfer?.id]);
    expect(ids({ actorId: ACTOR })).toEqual([purchase?.id, adjustment?.id]);
    expect(ids({ baseId: BASE_B })).toEqual([transfer?.id]);
    expect(ids({ entityId })).toEqual(rows.map((row) => row.id));
    expect(ids({ action: "PURCHASE_CREATED", actorId: OTHER_ACTOR })).toEqual(
      [],
    );
    expect(ids({ actorId: ACTOR, baseId: BASE_A })).toEqual([
      purchase?.id,
      adjustment?.id,
    ]);
  });

  it("treats from as inclusive and to as exclusive in UTC", () => {
    const entityId = unique("date");
    const inside = seedRow({
      entityId,
      createdAt: "2026-12-31T23:59:59.000Z",
    });
    const boundary = seedRow({
      entityId,
      createdAt: "2027-01-01T00:00:00Z",
    });
    const before = seedRow({
      entityId,
      createdAt: "2026-11-30T23:59:59.999Z",
    });
    for (const row of [inside, boundary, before]) {
      insertAuditLog(getDb(), row);
    }

    const page = findAuditLogPage(
      getDb(),
      query({ entityId, from: "2026-12-01", to: "2027-01-01", order: "asc" }),
      { kind: "all" },
    );
    expect(page.total).toBe(1);
    expect(page.rows.map((row) => row.id)).toEqual([inside.id]);
  });

  it("paginates deterministically with id as the tiebreaker", () => {
    const entityId = unique("page");
    const createdAt = "2026-12-20T12:00:00.000Z";
    const prefix = unique("row");
    const ids = {
      a: `${prefix}_a`,
      b: `${prefix}_b`,
      c: `${prefix}_c`,
    };
    for (const id of [ids.b, ids.a, ids.c]) {
      insertAuditLog(getDb(), seedRow({ id, entityId, createdAt }));
    }

    const page = (pageNumber: number, order: "asc" | "desc") =>
      findAuditLogPage(
        getDb(),
        query({ entityId, page: pageNumber, pageSize: 2, order }),
        { kind: "all" },
      );

    expect(page(1, "desc").rows.map((row) => row.id)).toEqual([ids.c, ids.b]);
    expect(page(1, "desc").total).toBe(3);
    expect(page(2, "desc").rows.map((row) => row.id)).toEqual([ids.a]);
    expect(page(3, "desc").rows).toEqual([]);
    expect(page(3, "desc").total).toBe(3);
    expect(page(1, "asc").rows.map((row) => row.id)).toEqual([ids.a, ids.b]);
  });

  it("maps rows to the DTO with parsed snapshots and display names", () => {
    const entityId = unique("dto");
    insertAuditLog(
      getDb(),
      seedRow({
        entityId,
        beforeJson: '{"status":"DRAFT"}',
        afterJson: '{"status":"RECEIVED"}',
      }),
    );
    insertAuditLog(
      getDb(),
      seedRow({
        entityId,
        actorId: null,
        action: "RECONCILIATION_RUN",
        entityType: "RECONCILIATION",
        baseId: null,
        beforeJson: null,
        afterJson: '{"trigger":"MANUAL"}',
      }),
    );

    const { rows } = findAuditLogPage(
      getDb(),
      query({ entityId, order: "asc" }),
      { kind: "all" },
    );
    const [userRow, systemRow] = rows.map(toAuditLogDto);
    expect(userRow?.actorName).toBe("Auditor One");
    expect(userRow?.before).toEqual({ status: "DRAFT" });
    expect(userRow?.after).toEqual({ status: "RECEIVED" });
    expect(systemRow?.actorId).toBeNull();
    expect(systemRow?.actorName).toBe("System");
  });

  it("fails loudly on a stored payload that is not an object", () => {
    const entityId = unique("corrupt");
    insertAuditLog(getDb(), seedRow({ entityId, afterJson: "[1,2]" }));
    const { rows } = findAuditLogPage(getDb(), query({ entityId }), {
      kind: "all",
    });
    expect(() => rows.map(toAuditLogDto)).toThrowError(
      expect.objectContaining({ code: "INTERNAL_ERROR" }),
    );
  });
});

describe("append-only surface (LLD 09 §4.3, AUD-1)", () => {
  it("exposes only insert and read from the repository", () => {
    expect(Object.keys(repository).sort()).toEqual([
      "findAuditLogPage",
      "insertAuditLog",
    ]);
  });

  it("exposes only record from the service", () => {
    expect(Object.keys(auditService)).toEqual(["record"]);
    expect(Object.keys(createAuditService())).toEqual(["record"]);
  });
});
