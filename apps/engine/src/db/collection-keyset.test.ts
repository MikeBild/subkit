import { describe, expect, test } from "bun:test";
import { sql } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import {
  afterKey,
  afterKeyFlag,
  formatCollectionCursor,
  InvalidCollectionCursorError,
  type KeyColumn,
  pageKeyedRows,
  parseCollectionCursor,
} from "./collection-keyset.ts";

const dialect = new PgDialect();

const columns: KeyColumn[] = [
  { expr: sql.raw("updated_at"), direction: "desc", cast: "timestamptz" },
  { expr: sql.raw("id"), direction: "asc", cast: "uuid" },
];

describe("collection cursor", () => {
  test("round-trips the key within the same scope", () => {
    const raw = formatCollectionCursor("tasks:name:asc", ["Alpha", "b6b1"]);
    expect(raw).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(parseCollectionCursor(raw, "tasks:name:asc", 2)).toEqual(["Alpha", "b6b1"]);
  });

  test("rejects a cursor from another scope", () => {
    const raw = formatCollectionCursor("tasks:name:asc", ["Alpha", "b6b1"]);
    expect(() => parseCollectionCursor(raw, "tasks:name:desc", 2)).toThrow(
      InvalidCollectionCursorError,
    );
  });

  test("rejects a key of the wrong length", () => {
    const raw = formatCollectionCursor("s", ["a"]);
    expect(() => parseCollectionCursor(raw, "s", 2)).toThrow(InvalidCollectionCursorError);
  });

  test("rejects garbage and non-string keys", () => {
    expect(() => parseCollectionCursor("not a cursor!", "s", 1)).toThrow(
      InvalidCollectionCursorError,
    );
    expect(() => parseCollectionCursor("", "s", 1)).toThrow(InvalidCollectionCursorError);
    const numeric = Buffer.from(JSON.stringify({ v: 1, s: "s", k: [1] })).toString("base64url");
    expect(() => parseCollectionCursor(numeric, "s", 1)).toThrow(InvalidCollectionCursorError);
    const json = Buffer.from("{").toString("base64url");
    expect(() => parseCollectionCursor(json, "s", 1)).toThrow(InvalidCollectionCursorError);
  });
});

describe("afterKey", () => {
  test("expands mixed directions into a lexicographic predicate", () => {
    const query = dialect.sqlToQuery(afterKey(columns, ["2026-12-05T10:00:00.000000Z", "u1"]));
    expect(query.sql).toBe(
      "(updated_at < $1::timestamptz or (updated_at = $2::timestamptz and id > $3::uuid))",
    );
    expect(query.params).toEqual([
      "2026-12-05T10:00:00.000000Z",
      "2026-12-05T10:00:00.000000Z",
      "u1",
    ]);
  });

  test("a single column needs no disjunction", () => {
    const query = dialect.sqlToQuery(
      afterKey([{ expr: sql.raw("name"), direction: "asc" }], ["m"]),
    );
    expect(query.sql).toBe("name > $1");
  });

  test("throws when the key does not fit the columns", () => {
    expect(() => afterKey(columns, ["only-one"])).toThrow(InvalidCollectionCursorError);
  });

  test("the flag is true without a cursor", () => {
    expect(dialect.sqlToQuery(afterKeyFlag(columns, null)).sql).toBe("true");
  });
});

describe("pageKeyedRows", () => {
  const rows = ["a", "b", "c", "d", "e"].map((id, index) => ({
    id,
    key: [id],
    after: index >= 2,
  }));

  test("pages by offset and reports the last key while more rows follow", () => {
    const page = pageKeyedRows(rows, { limit: 2, offset: 1, cursor: null });
    expect(page.rows.map((r) => r.id)).toEqual(["b", "c"]);
    expect(page.total).toBe(5);
    expect(page.next_key).toEqual(["c"]);
  });

  test("pages after the cursor and ignores offset", () => {
    const page = pageKeyedRows(rows, { limit: 2, offset: 4, cursor: ["b"] });
    expect(page.rows.map((r) => r.id)).toEqual(["c", "d"]);
    expect(page.next_key).toEqual(["d"]);
  });

  test("the last page has no next key", () => {
    const page = pageKeyedRows(rows, { limit: 5, offset: 0, cursor: ["b"] });
    expect(page.rows.map((r) => r.id)).toEqual(["c", "d", "e"]);
    expect(page.next_key).toBeNull();
  });
});
