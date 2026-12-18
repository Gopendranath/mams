import { verifyPassword } from "better-auth/crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  ensureTestBase,
  ensureTestUser,
  setupTestDatabase,
  teardownTestDatabase,
  truncateTestTables,
} from "../../../tests/helpers/db";
import { getSqlite } from "./index";
import {
  SEED_PASSWORD,
  SeedError,
  seedDevelopmentDatabase,
  seedReferenceData,
} from "./seed";

const USER_ID = "user_hardening";
const BASE_ID = "base_hardening";
const EQUIPMENT_ID = "eq_hardening";
const CREATED_AT = "2026-01-01T00:00:00.000Z";

function countRows(table: string): number {
  const row = getSqlite()
    .prepare(`SELECT count(*) AS total FROM ${table}`)
    .get() as { total: number };
  return row.total;
}

function insertEquipmentType(): void {
  getSqlite()
    .prepare(
      `INSERT INTO equipment_types
        (id, name, category, tracking_mode, unit_of_measure, is_active, created_at, updated_at)
       VALUES (?, ?, 'OTHER', 'QUANTITY', 'UNIT', 1, ?, ?)`,
    )
    .run(EQUIPMENT_ID, "Hardening Widget", CREATED_AT, CREATED_AT);
}

describe("append-only and identity triggers", () => {
  beforeAll(() => {
    setupTestDatabase();
    ensureTestUser(USER_ID);
    ensureTestBase(BASE_ID, "HRD");
    insertEquipmentType();
  });

  afterAll(() => {
    teardownTestDatabase();
  });

  it("rejects UPDATE/DELETE on stock_movements and still allows INSERT", () => {
    const id = "mov_hardening";
    const sqlite = getSqlite();
    sqlite
      .prepare(
        `INSERT INTO stock_movements
          (id, base_id, equipment_type_id, asset_id, quantity_delta, kind, source_type,
           source_id, source_line_id, dedupe_key, occurred_at, recorded_at, actor_id)
         VALUES (?, ?, ?, NULL, 1, 'PURCHASE', 'PURCHASE', ?, ?, ?, '2026-01-01', ?, ?)`,
      )
      .run(
        id,
        BASE_ID,
        EQUIPMENT_ID,
        "pur_hardening",
        "line_hardening",
        "PURCHASE:pur_hardening:PURCHASE:line_hardening:-",
        CREATED_AT,
        USER_ID,
      );

    expect(() =>
      sqlite
        .prepare("UPDATE stock_movements SET quantity_delta = 2 WHERE id = ?")
        .run(id),
    ).toThrowError(/APPEND_ONLY: stock_movements/);
    expect(() =>
      sqlite.prepare("DELETE FROM stock_movements WHERE id = ?").run(id),
    ).toThrowError(/APPEND_ONLY: stock_movements/);
    expect(countRows("stock_movements")).toBe(1);
  });

  it("rejects UPDATE/DELETE on adjustments and still allows INSERT", () => {
    const id = "adj_hardening";
    const sqlite = getSqlite();
    sqlite
      .prepare(
        `INSERT INTO adjustments
          (id, base_id, equipment_type_id, asset_id, quantity_delta, reason, occurred_at, actor_id, created_at)
         VALUES (?, ?, ?, NULL, 1, 'Count correction', '2026-01-01', ?, ?)`,
      )
      .run(id, BASE_ID, EQUIPMENT_ID, USER_ID, CREATED_AT);

    expect(() =>
      sqlite
        .prepare("UPDATE adjustments SET quantity_delta = 2 WHERE id = ?")
        .run(id),
    ).toThrowError(/APPEND_ONLY: adjustments/);
    expect(() =>
      sqlite.prepare("DELETE FROM adjustments WHERE id = ?").run(id),
    ).toThrowError(/APPEND_ONLY: adjustments/);
    expect(countRows("adjustments")).toBe(1);
  });

  it("freezes asset identity columns but allows lifecycle updates", () => {
    const id = "asset_hardening";
    const sqlite = getSqlite();
    sqlite
      .prepare(
        `INSERT INTO assets
          (id, equipment_type_id, serial_number, status, base_id, created_at, updated_at)
         VALUES (?, ?, 'SN-0001', 'IN_STOCK', ?, ?, ?)`,
      )
      .run(id, EQUIPMENT_ID, BASE_ID, CREATED_AT, CREATED_AT);

    expect(() =>
      sqlite
        .prepare("UPDATE assets SET serial_number = 'SN-0002' WHERE id = ?")
        .run(id),
    ).toThrowError(/IMMUTABLE: asset identity/);
    expect(() =>
      sqlite
        .prepare("UPDATE assets SET equipment_type_id = ? WHERE id = ?")
        .run("other", id),
    ).toThrowError(/IMMUTABLE: asset identity/);

    sqlite
      .prepare(
        "UPDATE assets SET status = 'ASSIGNED', updated_at = ? WHERE id = ?",
      )
      .run(CREATED_AT, id);
    const row = sqlite
      .prepare("SELECT status FROM assets WHERE id = ?")
      .get(id) as { status: string };
    expect(row.status).toBe("ASSIGNED");
  });

  it("rejects UPDATE/DELETE on audit_logs and still allows INSERT", () => {
    const id = "audit_hardening";
    const sqlite = getSqlite();
    sqlite
      .prepare(
        `INSERT INTO audit_logs
          (id, actor_id, action, entity_type, entity_id, base_id, before_json, after_json,
           correlation_id, ip_address, user_agent)
         VALUES (?, ?, 'TEST_EVENT', 'TEST', 'entity_hardening', NULL, NULL, '{"ok":true}', 'req_hardening', NULL, NULL)`,
      )
      .run(id, USER_ID);

    expect(() =>
      sqlite
        .prepare("UPDATE audit_logs SET action = 'OTHER_EVENT' WHERE id = ?")
        .run(id),
    ).toThrowError(/audit_logs is append-only/);
    expect(() =>
      sqlite.prepare("DELETE FROM audit_logs WHERE id = ?").run(id),
    ).toThrowError(/audit_logs is append-only/);
    expect(countRows("audit_logs")).toBe(1);
  });

  it("rejects UPDATE/DELETE on assignment_returns and still allows INSERT", () => {
    const assignmentId = "asg_hardening";
    const itemId = "asg_item_hardening";
    const returnId = "asg_return_hardening";
    const sqlite = getSqlite();

    sqlite
      .prepare(
        `INSERT INTO assignments
          (id, base_id, assignee_name, assignee_service_number, assignee_rank, assignee_unit,
           assigned_at, status, notes, client_operation_id, created_by_id, closed_at, created_at, updated_at)
         VALUES (?, ?, 'Test Assignee', 'SN-1', 'Captain', 'Test Unit', '2026-01-01', 'OPEN', NULL,
           'op_hardening', ?, NULL, ?, ?)`,
      )
      .run(assignmentId, BASE_ID, USER_ID, CREATED_AT, CREATED_AT);
    sqlite
      .prepare(
        `INSERT INTO assignment_items
          (id, assignment_id, equipment_type_id, asset_id, quantity, returned_qty, expended_qty, created_at)
         VALUES (?, ?, ?, NULL, 1, 0, 0, ?)`,
      )
      .run(itemId, assignmentId, EQUIPMENT_ID, CREATED_AT);
    sqlite
      .prepare(
        `INSERT INTO assignment_returns
          (id, assignment_item_id, quantity, returned_at, returned_by_id, notes, client_operation_id, created_at)
         VALUES (?, ?, 1, ?, ?, NULL, 'op_return_hardening', ?)`,
      )
      .run(returnId, itemId, CREATED_AT, USER_ID, CREATED_AT);

    expect(() =>
      sqlite
        .prepare("UPDATE assignment_returns SET quantity = 2 WHERE id = ?")
        .run(returnId),
    ).toThrowError(/APPEND_ONLY: assignment_returns/);
    expect(() =>
      sqlite
        .prepare("DELETE FROM assignment_returns WHERE id = ?")
        .run(returnId),
    ).toThrowError(/APPEND_ONLY: assignment_returns/);
    expect(countRows("assignment_returns")).toBe(1);
  });
});

describe("hardening migration", () => {
  beforeAll(() => {
    setupTestDatabase();
  });

  afterAll(() => {
    teardownTestDatabase();
  });

  beforeEach(() => {
    truncateTestTables();
  });

  it("adds the (role, is_active) index on user", () => {
    const indexes = getSqlite()
      .prepare("PRAGMA index_list('user')")
      .all() as Array<{ name: string }>;
    expect(indexes.map((index) => index.name)).toContain(
      "ix_user_role_is_active",
    );
  });

  it("seeds reference data idempotently", () => {
    const first = seedReferenceData();
    expect(first).toEqual({ basesInserted: 2, equipmentTypesInserted: 4 });

    const second = seedReferenceData();
    expect(second).toEqual({ basesInserted: 0, equipmentTypesInserted: 0 });
    expect(countRows("bases")).toBe(2);
    expect(countRows("equipment_types")).toBe(4);
  });
});

function allTableCounts(): Record<string, number> {
  const tables = getSqlite()
    .prepare(
      `SELECT name FROM sqlite_master
       WHERE type = 'table'
         AND name NOT LIKE 'sqlite_%'
         AND name NOT LIKE '__drizzle%'
       ORDER BY name`,
    )
    .all() as Array<{ name: string }>;
  return Object.fromEntries(tables.map(({ name }) => [name, countRows(name)]));
}

describe("development seed", () => {
  beforeAll(() => {
    setupTestDatabase();
  });

  afterAll(() => {
    teardownTestDatabase();
  });

  it("refuses to run in production", async () => {
    const before = { user: countRows("user"), bases: countRows("bases") };

    await expect(
      seedDevelopmentDatabase({ nodeEnv: "production" }),
    ).rejects.toBeInstanceOf(SeedError);

    expect({ user: countRows("user"), bases: countRows("bases") }).toEqual(
      before,
    );
  });

  it("seeds master data and one hashed-password user per role", async () => {
    const report = await seedDevelopmentDatabase({ nodeEnv: "test" });

    expect(report.reference).toEqual({
      basesInserted: 2,
      equipmentTypesInserted: 4,
    });
    expect(report.users.created).toEqual([
      "admin@mams.local",
      "commander@mams.local",
      "logistics@mams.local",
    ]);
    expect(countRows("bases")).toBe(2);
    expect(countRows("equipment_types")).toBe(4);

    const users = getSqlite()
      .prepare("SELECT email, role, is_active FROM user ORDER BY email")
      .all();
    expect(users).toEqual([
      { email: "admin@mams.local", role: "ADMIN", is_active: 1 },
      { email: "commander@mams.local", role: "BASE_COMMANDER", is_active: 1 },
      {
        email: "logistics@mams.local",
        role: "LOGISTICS_OFFICER",
        is_active: 1,
      },
    ]);

    for (const { email } of users as Array<{ email: string }>) {
      const credential = getSqlite()
        .prepare(
          `SELECT a.provider_id AS providerId, a.password AS password
           FROM account a JOIN user u ON u.id = a.user_id
           WHERE u.email = ?`,
        )
        .get(email) as { providerId: string; password: string };
      expect(credential.providerId).toBe("credential");
      expect(credential.password).not.toBe(SEED_PASSWORD);
      expect(credential.password).not.toContain(SEED_PASSWORD);
      await expect(
        verifyPassword({ hash: credential.password, password: SEED_PASSWORD }),
      ).resolves.toBe(true);
    }

    const grants = getSqlite()
      .prepare(
        `SELECT u.email AS email, b.code AS code
         FROM user_base_access g
         JOIN user u ON u.id = g.user_id
         JOIN bases b ON b.id = g.base_id
         ORDER BY u.email, b.code`,
      )
      .all();
    expect(grants).toEqual([
      { email: "commander@mams.local", code: "ALPHA" },
      { email: "logistics@mams.local", code: "ALPHA" },
      { email: "logistics@mams.local", code: "BRAVO" },
    ]);
  });

  it("seeds the representative transactional dataset", () => {
    const transferStatuses = getSqlite()
      .prepare(
        "SELECT status, count(*) AS total FROM transfers GROUP BY status ORDER BY status",
      )
      .all();
    expect(transferStatuses).toEqual([
      { status: "CANCELLED", total: 1 },
      { status: "DISPATCHED", total: 1 },
      { status: "DRAFT", total: 1 },
      { status: "RECEIVED", total: 1 },
      { status: "REVERSED", total: 1 },
    ]);

    const assignmentStatuses = getSqlite()
      .prepare(
        "SELECT status, count(*) AS total FROM assignments GROUP BY status ORDER BY status",
      )
      .all();
    expect(assignmentStatuses).toEqual([
      { status: "OPEN", total: 1 },
      { status: "PARTIALLY_RETURNED", total: 1 },
      { status: "RETURNED", total: 1 },
    ]);

    expect(countRows("purchases")).toBe(2);
    expect(countRows("expenditures")).toBe(2);
    expect(countRows("assignment_returns")).toBe(2);
    expect(countRows("adjustments")).toBe(1);
    expect(countRows("assets")).toBe(7);
    expect(countRows("stock_movements")).toBeGreaterThan(0);
    expect(countRows("audit_logs")).toBeGreaterThan(0);

    // Every balance equals its ledger sum and every assigned quantity equals
    // the outstanding assignment total for that (base, equipment type).
    const drift = getSqlite()
      .prepare(
        `SELECT b.base_id AS baseId,
                b.on_hand_qty - COALESCE((
                  SELECT SUM(m.quantity_delta) FROM stock_movements m
                  WHERE m.base_id = b.base_id
                    AND m.equipment_type_id = b.equipment_type_id
                ), 0) AS onHandDiff,
                b.assigned_qty - COALESCE((
                  SELECT SUM(ai.quantity - ai.returned_qty - ai.expended_qty)
                  FROM assignment_items ai
                  JOIN assignments a ON a.id = ai.assignment_id
                  WHERE a.base_id = b.base_id
                    AND ai.equipment_type_id = b.equipment_type_id
                ), 0) AS assignedDiff
         FROM inventory_balances b`,
      )
      .all() as Array<{
      baseId: string;
      onHandDiff: number;
      assignedDiff: number;
    }>;
    expect(drift.length).toBeGreaterThan(0);
    for (const row of drift) {
      expect({ baseId: row.baseId, onHandDiff: row.onHandDiff }).toEqual({
        baseId: row.baseId,
        onHandDiff: 0,
      });
      expect(row.assignedDiff).toBe(0);
    }

    // Conservation: on-hand + in-transit = purchases + adjustments
    // - expenditures.
    const totals = getSqlite()
      .prepare(
        `SELECT
           (SELECT COALESCE(SUM(on_hand_qty), 0) FROM inventory_balances)
             AS onHand,
           (SELECT COALESCE(SUM(MAX(out_qty - in_qty, 0)), 0) FROM (
              SELECT source_id, equipment_type_id,
                     SUM(CASE WHEN kind = 'TRANSFER_OUT' THEN -quantity_delta
                              ELSE 0 END) AS out_qty,
                     SUM(CASE WHEN kind = 'TRANSFER_IN' THEN quantity_delta
                              ELSE 0 END) AS in_qty
              FROM stock_movements WHERE source_type = 'TRANSFER'
              GROUP BY source_id, equipment_type_id
            )) AS inTransit,
           (SELECT COALESCE(SUM(quantity_delta), 0) FROM stock_movements
             WHERE kind = 'PURCHASE') AS purchased,
           (SELECT COALESCE(SUM(quantity_delta), 0) FROM stock_movements
             WHERE kind = 'ADJUSTMENT') AS adjusted,
           (SELECT COALESCE(SUM(-quantity_delta), 0) FROM stock_movements
             WHERE kind = 'EXPENDITURE') AS expended`,
      )
      .get() as {
      onHand: number;
      inTransit: number;
      purchased: number;
      adjusted: number;
      expended: number;
    };
    expect(totals.onHand + totals.inTransit).toBe(
      totals.purchased + totals.adjusted - totals.expended,
    );
    expect(totals.inTransit).toBeGreaterThan(0);
  });

  it("is idempotent: a second run inserts nothing", async () => {
    const before = allTableCounts();

    const report = await seedDevelopmentDatabase({ nodeEnv: "test" });

    expect(allTableCounts()).toEqual(before);
    expect(report.reference).toEqual({
      basesInserted: 0,
      equipmentTypesInserted: 0,
    });
    expect(report.users.created).toEqual([]);
    expect(report.dataset.created).toEqual([]);
  });
});
