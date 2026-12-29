import { afterAll, beforeAll, expect, test } from "bun:test";
import { SQL } from "bun";

// bug #1755: the QA-14502 ledger writer derived the schema from `regclass::text`, which
// PostgreSQL prints without its schema when that schema is on the search_path, so it
// inserted into `llm_usage.llm_usage`. These tests run the real ledger.mjs against a
// throwaway database on the job's PostgreSQL (DATABASE_URL).
const adminUrl = process.env.DATABASE_URL;
const database = `qa14502_ledger_${process.pid}_${Date.now()}`;
const tenant = "00000000-0000-4000-8000-000000000001";
const user = "00000000-0000-4000-8000-000000000002";
let admin: SQL;
let url: string;

const columns = `id bigserial PRIMARY KEY, tenant_id uuid NOT NULL, user_id uuid, actor_type text NOT NULL,
  flow text NOT NULL, model text NOT NULL, prompt_tokens integer NOT NULL, completion_tokens integer NOT NULL,
  total_tokens integer NOT NULL, cache_read_tokens integer NOT NULL, result text NOT NULL,
  created_at timestamptz NOT NULL, month_bucket integer NOT NULL`;

async function withDatabase<T>(run: (sql: SQL) => Promise<T>): Promise<T> {
  const sql = new SQL({ url, max: 1, prepare: false });
  try {
    return await run(sql);
  } finally {
    await sql.close();
  }
}

// Each case starts from an empty database with only the layout it names.
async function layout(statements: string[]) {
  await withDatabase(async (sql) => {
    await sql.unsafe("DROP SCHEMA IF EXISTS subkit CASCADE; DROP TABLE IF EXISTS public.llm_usage");
    for (const statement of statements) await sql.unsafe(statement);
  });
  await admin.unsafe(`ALTER DATABASE "${database}" RESET search_path`);
}

async function runLedger() {
  const input = {
    tenant_id: tenant,
    user_id: user,
    rows: [
      {
        created_at: "2026-12-01T10:00:00.000Z",
        model: "synthetic-cached",
        prompt_tokens: 50000,
        completion_tokens: 0,
        cache_read_tokens: 50000,
      },
      {
        created_at: "2026-12-01T10:01:00.000Z",
        model: "synthetic-cached",
        prompt_tokens: 50000,
        completion_tokens: 0,
        cache_read_tokens: 0,
      },
    ],
  };
  const child = Bun.spawn(["bun", "qa/mcp/qa14502/ledger.mjs"], {
    stdin: new Blob([JSON.stringify(input)]),
    stdout: "pipe",
    stderr: "pipe",
    env: { PATH: process.env.PATH, QA_DATABASE_URL: url },
  });
  const [stdout, stderr, status] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { status, stdout, stderr };
}

async function rowsIn(table: string) {
  return withDatabase(async (sql) =>
    (await sql.unsafe(`SELECT cache_read_tokens FROM ${table} ORDER BY id`)).map(
      (row: { cache_read_tokens: number }) => row.cache_read_tokens,
    ),
  );
}

beforeAll(async () => {
  if (!adminUrl) return;
  admin = new SQL({ url: adminUrl, max: 1, prepare: false });
  await admin.unsafe(`CREATE DATABASE "${database}"`);
  const target = new URL(adminUrl);
  target.pathname = `/${database}`;
  url = target.toString();
});

afterAll(async () => {
  if (!adminUrl) return;
  await admin.unsafe(`DROP DATABASE IF EXISTS "${database}" WITH (FORCE)`);
  await admin.close();
});

test.skipIf(!adminUrl)(
  "bug #1755: ledger writes into subkit.llm_usage when subkit is on the search_path",
  async () => {
    await layout(["CREATE SCHEMA subkit", `CREATE TABLE subkit.llm_usage (${columns})`]);
    await admin.unsafe(`ALTER DATABASE "${database}" SET search_path = subkit, public`);

    const result = await runLedger();

    expect(result.stderr).not.toContain("llm_usage.llm_usage");
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({ inserted: 2, table: "subkit.llm_usage" });
    expect(await rowsIn("subkit.llm_usage")).toEqual([50000, 0]);
  },
);

test.skipIf(!adminUrl)(
  "ledger writes into subkit.llm_usage when subkit is off the search_path",
  async () => {
    await layout(["CREATE SCHEMA subkit", `CREATE TABLE subkit.llm_usage (${columns})`]);

    const result = await runLedger();

    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({ inserted: 2, table: "subkit.llm_usage" });
    expect(await rowsIn("subkit.llm_usage")).toEqual([50000, 0]);
  },
);

test.skipIf(!adminUrl)(
  "ledger prefers subkit.llm_usage over an older public.llm_usage",
  async () => {
    await layout([
      "CREATE SCHEMA subkit",
      `CREATE TABLE subkit.llm_usage (${columns})`,
      `CREATE TABLE public.llm_usage (${columns})`,
    ]);
    await admin.unsafe(`ALTER DATABASE "${database}" SET search_path = subkit, public`);

    const result = await runLedger();

    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({ inserted: 2, table: "subkit.llm_usage" });
    expect(await rowsIn("public.llm_usage")).toEqual([]);
  },
);

test.skipIf(!adminUrl)("ledger falls back to public.llm_usage for the older layout", async () => {
  await layout([`CREATE TABLE public.llm_usage (${columns})`]);

  const result = await runLedger();

  expect(result.status).toBe(0);
  expect(JSON.parse(result.stdout)).toEqual({ inserted: 2, table: "public.llm_usage" });
  expect(await rowsIn("public.llm_usage")).toEqual([50000, 0]);
});

test.skipIf(!adminUrl)(
  "ledger fails clearly when the Engine database has no llm_usage table",
  async () => {
    await layout([]);

    const result = await runLedger();

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("the Engine database has no llm_usage table");
    expect(result.stdout).toBe("");
  },
);
