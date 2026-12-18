import Database from "better-sqlite3";
import { sqliteTable, text } from "drizzle-orm/sqlite-core";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  setupTestDatabase,
  teardownTestDatabase,
  truncateTestTables,
} from "../../../tests/helpers/db";
import { getSqlite } from "./index";
import { withReadTransaction, withTransaction } from "./tx";

const testProbe = sqliteTable("test_probe", {
  id: text("id").primaryKey(),
  value: text("value"),
});

function probeIds(): string[] {
  return (
    getSqlite()
      .prepare("select id from test_probe order by id")
      .all() as Array<{ id: string }>
  ).map((row) => row.id);
}

describe("transaction helpers", () => {
  beforeAll(() => {
    setupTestDatabase();
  });

  afterAll(() => {
    teardownTestDatabase();
  });

  beforeEach(() => {
    truncateTestTables();
  });

  it("commits and returns the callback value", () => {
    const value = withTransaction((tx) => {
      tx.insert(testProbe).values({ id: "p1", value: "a" }).run();
      return "done";
    });
    expect(value).toBe("done");
    expect(probeIds()).toEqual(["p1"]);
  });

  it("rolls back everything when the callback throws", () => {
    expect(() =>
      withTransaction((tx) => {
        tx.insert(testProbe).values({ id: "p2", value: "b" }).run();
        throw new Error("boom");
      }),
    ).toThrowError("boom");
    expect(probeIds()).toEqual([]);
    expect(getSqlite().inTransaction).toBe(false);
  });

  it("rejects nested write transactions and rolls the outer one back", () => {
    expect(() =>
      withTransaction((tx) => {
        tx.insert(testProbe).values({ id: "p3", value: "c" }).run();
        withTransaction(() => "inner");
      }),
    ).toThrowError(/Nested transaction/);
    expect(probeIds()).toEqual([]);
  });

  it("rejects an async callback and rolls back its synchronous writes", () => {
    expect(() =>
      withTransaction((tx) => {
        tx.insert(testProbe).values({ id: "p4", value: "d" }).run();
        return Promise.resolve("late") as unknown as string;
      }),
    ).toThrowError(/synchronous/);
    expect(probeIds()).toEqual([]);
    expect(getSqlite().inTransaction).toBe(false);
  });

  it("opens BEGIN IMMEDIATE up front: a second writer gets SQLITE_BUSY", () => {
    const databasePath = process.env.DATABASE_PATH as string;
    const second = new Database(databasePath, { timeout: 100 });
    try {
      withTransaction(() => {
        let code: string | undefined;
        try {
          second
            .prepare("insert into test_probe (id, value) values ('other', 'x')")
            .run();
        } catch (error) {
          code = (error as { code?: string }).code;
        }
        expect(code).toBe("SQLITE_BUSY");
      });
    } finally {
      second.close();
    }
  });

  it("provides a read snapshot and rejects nesting", () => {
    withTransaction((tx) => {
      tx.insert(testProbe).values({ id: "p5", value: "e" }).run();
    });

    const count = withReadTransaction((tx) => {
      const rows = tx.select().from(testProbe).all();
      return rows.length;
    });
    expect(count).toBe(1);

    expect(() =>
      withReadTransaction(() => withReadTransaction(() => 1)),
    ).toThrowError(/Nested transaction/);
  });
});
