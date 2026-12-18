import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  ensureTestBase,
  ensureTestUser,
  setupTestDatabase,
  teardownTestDatabase,
  truncateTestTables,
} from "../../../tests/helpers/db";
import { getSqlite } from "./index";
import { BootstrapAdminError, seedAdmin } from "./seed-admin";
import { seedReferenceData } from "./seed";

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
    expect(first).toEqual({ basesInserted: 2, equipmentTypesInserted: 3 });

    const second = seedReferenceData();
    expect(second).toEqual({ basesInserted: 0, equipmentTypesInserted: 0 });
    expect(countRows("bases")).toBe(2);
    expect(countRows("equipment_types")).toBe(3);
  });

  it("seeds the first Admin once and refuses an existing account", async () => {
    const password = "correct-horse-battery";
    const result = await seedAdmin("New.Admin@example.test", password);

    expect(result.email).toBe("new.admin@example.test");
    const admin = getSqlite()
      .prepare("SELECT id, email, role, is_active FROM user WHERE id = ?")
      .get(result.userId) as {
      id: string;
      email: string;
      role: string;
      is_active: number;
    };
    expect(admin).toEqual({
      id: result.userId,
      email: "new.admin@example.test",
      role: "ADMIN",
      is_active: 1,
    });

    const credential = getSqlite()
      .prepare("SELECT provider_id, password FROM account WHERE user_id = ?")
      .get(result.userId) as { provider_id: string; password: string };
    expect(credential.provider_id).toBe("credential");
    expect(credential.password).not.toBe(password);

    const refusal = await seedAdmin(
      "new.admin@example.test",
      "another-long-password",
    ).catch((error: unknown) => error);
    expect(refusal).toBeInstanceOf(BootstrapAdminError);
    expect((refusal as Error).message).not.toContain("another-long-password");
    expect(countRows("user")).toBe(1);
    expect(countRows("account")).toBe(1);
  });
});
