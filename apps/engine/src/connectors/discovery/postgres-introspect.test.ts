import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createTestDb, type TestDb } from "../../db/tests/setup.ts";
import { looksLikePostgresUrl, postgresIntrospectStrategy } from "./postgres-introspect.ts";

let ctx: TestDb;

beforeAll(async () => {
  ctx = await createTestDb("postgres_introspect");
  await ctx.pool.query(`
    CREATE TABLE customers (
      id serial PRIMARY KEY,
      email text NOT NULL,
      created_at timestamptz DEFAULT now()
    );
    CREATE TABLE orders (
      id serial PRIMARY KEY,
      customer_id int REFERENCES customers(id),
      total_cents int,
      status text DEFAULT 'pending'
    );
    CREATE TABLE order_lines (
      order_id int REFERENCES orders(id),
      line_no int,
      PRIMARY KEY (order_id, line_no)
    );
    CREATE TABLE line_notes (
      id serial PRIMARY KEY,
      order_id int,
      line_no int,
      FOREIGN KEY (order_id, line_no) REFERENCES order_lines(order_id, line_no)
    );
    CREATE SCHEMA billing;
    CREATE TABLE billing.invoices (
      id serial PRIMARY KEY,
      customer_id int REFERENCES subkit.customers(id)
    );
  `);
});

afterAll(async () => {
  await ctx.cleanup();
});

describe("looksLikePostgresUrl", () => {
  test("matches postgres:// and postgresql:// URIs", () => {
    expect(looksLikePostgresUrl("postgres://u:p@h:5432/db")).toBe(true);
    expect(looksLikePostgresUrl("postgresql://h/db")).toBe(true);
    expect(looksLikePostgresUrl("POSTGRES://h/db")).toBe(true);
  });

  test("rejects non-postgres protocols", () => {
    expect(looksLikePostgresUrl("https://example.com")).toBe(false);
    expect(looksLikePostgresUrl("mysql://h/db")).toBe(false);
    expect(looksLikePostgresUrl("not-a-url")).toBe(false);
  });
});

describe("postgresIntrospectStrategy", () => {
  test("emits a Markdown corpus with tables, columns, primary + foreign keys", async () => {
    const result = await postgresIntrospectStrategy.fetch(ctx.url, {});

    expect(result.strategy).toBe("postgres-introspect");
    expect(result.spec_version).toBeNull();
    expect(result.endpoints).toEqual([]);
    expect(result.title).toBeTruthy();

    const corpus = result.text_corpus ?? "";
    expect(corpus).toContain("## subkit.customers");
    expect(corpus).toContain("## subkit.orders");
    expect(corpus).toContain("| email | text | NO |");
    expect(corpus).toContain("| total_cents | integer | YES |");
    expect(corpus).toMatch(/\| id \| integer \| NO \|.*\| PK \|/);
    expect(corpus).toContain("**Foreign keys:**");
    expect(corpus).toContain("`customer_id` → `subkit.customers.id`");
  });

  test("pairs composite and cross-schema foreign key columns by position", async () => {
    const corpus = (await postgresIntrospectStrategy.fetch(ctx.url, {})).text_corpus ?? "";
    const section = (table: string) => {
      const start = corpus.indexOf(`## ${table}\n`);
      expect(start).toBeGreaterThanOrEqual(0);
      const end = corpus.indexOf("\n## ", start + 1);
      return corpus.slice(start, end === -1 ? undefined : end);
    };
    const edges = (table: string) =>
      section(table)
        .split("\n")
        .filter((line) => line.startsWith("- `"));

    expect(edges("subkit.line_notes")).toEqual([
      "- `order_id` → `subkit.order_lines.order_id`",
      "- `line_no` → `subkit.order_lines.line_no`",
    ]);
    expect(edges("subkit.order_lines")).toEqual(["- `order_id` → `subkit.orders.id`"]);
    expect(edges("billing.invoices")).toEqual(["- `customer_id` → `subkit.customers.id`"]);
  });

  test("declines non-postgres URLs", () => {
    expect(postgresIntrospectStrategy.canHandle("https://api.example.com")).toBe(false);
    expect(postgresIntrospectStrategy.canHandle("postgres://h/db")).toBe(true);
  });
});
