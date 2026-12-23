import { S3Client, SQL } from "bun";

const PREFIX = "subkit-rls/";
const KEY_PATTERN = /^subkit-rls\/\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}Z\.tar$/;
const SYSTEM_SCHEMAS = ["pg_catalog", "information_schema"];

function describe(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const code = (error as { code?: unknown }).code;
  return code === undefined
    ? `${error.name}: ${error.message}`
    : `${error.name} ${String(code)}: ${error.message}`;
}

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`missing environment variable ${name}`);
  return value;
}

type Table = { schema: string; name: string; file: string; rls: boolean };
type Sequence = { schema: string; name: string; last_value: string; is_called: boolean };

function quoteIdent(value: string): string {
  return `"${value.replaceAll('"', '""')}"`;
}

function qualified(item: { schema: string; name: string }): string {
  return `${quoteIdent(item.schema)}.${quoteIdent(item.name)}`;
}

async function tables(tx: SQL): Promise<Table[]> {
  const rows: { schema: string; name: string; rls: boolean; readable: boolean }[] = await tx`
    SELECT n.nspname AS schema, c.relname AS name, c.relrowsecurity AS rls,
           has_table_privilege(c.oid, 'SELECT') AS readable
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind = 'r'
      AND n.nspname <> ALL(${SYSTEM_SCHEMAS})
      AND n.nspname NOT LIKE 'pg\\_toast%'
      AND n.nspname NOT LIKE 'pg\\_temp%'
    ORDER BY 1, 2`;
  const unreadable = rows.filter((row) => !row.readable);
  if (unreadable.length > 0)
    throw new Error(
      `tables not readable: ${unreadable.map((t) => `${t.schema}.${t.name}`).join(", ")}`,
    );
  return rows.map((row, index) => ({
    schema: row.schema,
    name: row.name,
    rls: row.rls,
    file: `data/${String(index + 1).padStart(4, "0")}.copy.gz`,
  }));
}

async function sequences(tx: SQL): Promise<Sequence[]> {
  const rows: { schema: string; name: string }[] = await tx`
    SELECT n.nspname AS schema, c.relname AS name
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind = 'S' AND n.nspname <> ALL(${SYSTEM_SCHEMAS})
    ORDER BY 1, 2`;
  const result: Sequence[] = [];
  for (const row of rows) {
    const [state] =
      await tx`SELECT last_value::text AS last_value, is_called FROM ${tx(row.schema)}.${tx(row.name)}`;
    result.push({ ...row, last_value: state.last_value, is_called: state.is_called });
  }
  return result;
}

async function migration(tx: SQL): Promise<string | null> {
  const [present] = await tx`SELECT to_regclass('subkit.__drizzle_migrations') IS NOT NULL AS ok`;
  if (!present.ok) return null;
  const [row] = await tx`SELECT tag FROM subkit.__drizzle_migrations ORDER BY id DESC LIMIT 1`;
  return row?.tag ?? null;
}

async function liveCounts(tx: SQL, list: Table[]): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  for (const table of list) {
    const [row] = await tx`SELECT count(*)::bigint AS n FROM ${tx(table.schema)}.${tx(table.name)}`;
    counts.set(table.file, Number(row.n));
  }
  return counts;
}

async function run(cmd: string[], env: Record<string, string | undefined>): Promise<string> {
  const proc = Bun.spawn(cmd, { env, stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (code !== 0) throw new Error(`${cmd[0]} exited with ${code}: ${err.trim().slice(-2000)}`);
  return out;
}

function copyScript(snapshot: string, dir: string, list: Table[]): string {
  const lines = [
    "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;",
    `SET TRANSACTION SNAPSHOT '${snapshot.replaceAll("'", "''")}';`,
    "SET LOCAL subkit.rls_scope = 'system';",
  ];
  for (const table of list) {
    lines.push(
      `\\copy (SELECT * FROM ${qualified(table)}) TO PROGRAM 'gzip -c > ${dir}/${table.file}'`,
    );
  }
  lines.push("COMMIT;");
  return `${lines.join("\n")}\n`;
}

async function fileRows(path: string): Promise<number> {
  const out = await run(["sh", "-c", 'gzip -dc "$0" | wc -l', path], { PATH: process.env.PATH });
  return Number(out.trim());
}

async function prune(s3: S3Client, keep: number): Promise<string[]> {
  const listed = await s3.list({ prefix: PREFIX, maxKeys: 1000 });
  const keys = (listed.contents ?? [])
    .map((entry) => entry.key)
    .filter((key) => KEY_PATTERN.test(key))
    .sort();
  const removed = keys.slice(0, Math.max(0, keys.length - keep));
  for (const key of removed) await s3.delete(key);
  return removed;
}

async function main(): Promise<void> {
  const url = required("BACKUP_DATABASE_URL");
  const s3 = new S3Client({
    accessKeyId: required("BACKUP_S3_ACCESS_KEY_ID"),
    secretAccessKey: required("BACKUP_S3_SECRET_ACCESS_KEY"),
    endpoint: required("BACKUP_S3_ENDPOINT"),
    bucket: required("BACKUP_S3_BUCKET"),
    region: process.env.BACKUP_S3_REGION || "us-east-1",
  });
  const stamp = new Date()
    .toISOString()
    .replace(/\.\d+Z$/, "Z")
    .replaceAll(":", "-");
  const dir = `/tmp/${stamp}`;
  const archive = `/tmp/${stamp}.tar`;
  const env = { PATH: process.env.PATH };
  const db = new SQL({ url, max: 1 });
  try {
    await run(["mkdir", "-p", `${dir}/data`], env);
    const reserved = await db.reserve();
    try {
      await reserved`BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY`;
      await reserved`SET LOCAL subkit.rls_scope = 'system'`;
      const [snapshot] = await reserved`SELECT pg_export_snapshot() AS id`;
      const list = await tables(reserved);
      const seqs = await sequences(reserved);
      const tag = await migration(reserved);
      const live = await liveCounts(reserved, list);
      await Bun.write(`${dir}/copy.sql`, copyScript(snapshot.id, dir, list));
      await run(
        ["psql", "-X", "-q", "-v", "ON_ERROR_STOP=1", `--dbname=${url}`, `--file=${dir}/copy.sql`],
        env,
      );
      await reserved`COMMIT`;
      await Bun.file(`${dir}/copy.sql`).delete();
      const dumped = new Map<string, number>();
      for (const table of list) dumped.set(table.file, await fileRows(`${dir}/${table.file}`));
      const mismatches = list.filter((table) => dumped.get(table.file) !== live.get(table.file));
      if (list.length === 0 || mismatches.length > 0) {
        throw new Error(
          `row check failed: ${JSON.stringify({ tables: list.length, mismatches: mismatches.map((t) => ({ table: `${t.schema}.${t.name}`, live: live.get(t.file), dump: dumped.get(t.file) })) })}`,
        );
      }
      await Bun.write(
        `${dir}/manifest.json`,
        JSON.stringify(
          {
            format: "subkit-copy-v1",
            created_at: new Date().toISOString(),
            migration: tag,
            tables: list.map((t) => ({
              schema: t.schema,
              name: t.name,
              file: t.file,
              rls: t.rls,
              rows: live.get(t.file),
            })),
            sequences: seqs,
          },
          null,
          2,
        ),
      );
      await run(["tar", "-cf", archive, "-C", dir, "."], env);
      await run(["rm", "-rf", dir], env);
      const body = Bun.file(archive);
      const key = `${PREFIX}${stamp}.tar`;
      await s3.write(key, body, { type: "application/x-tar" }).catch((error: unknown) => {
        throw new Error(`upload of ${key} failed: ${describe(error)}`);
      });
      const stored = await s3.stat(key);
      if (stored.size !== body.size)
        throw new Error(`upload size mismatch: ${stored.size} != ${body.size}`);
      const removed =
        process.env.BACKUP_PRUNE === "1"
          ? await prune(s3, Number(process.env.BACKUP_KEEP || "14"))
          : [];
      console.log(
        JSON.stringify({
          ok: true,
          key,
          bytes: body.size,
          migration: tag,
          tables: list.length,
          rls_tables: list.filter((t) => t.rls).length,
          rows: [...live.values()].reduce((a, b) => a + b, 0),
          sequences: seqs.length,
          pruned: removed.length,
        }),
      );
    } finally {
      reserved.release();
    }
  } finally {
    await db.close();
    await run(["rm", "-rf", dir, archive], env).catch(() => undefined);
  }
}

main().catch((error: unknown) => {
  console.error(JSON.stringify({ ok: false, error: describe(error) }));
  process.exit(1);
});
