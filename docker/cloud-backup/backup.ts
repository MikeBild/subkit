import { S3Client, SQL } from "bun";

const PREFIX = "subkit-rls/";
const KEY_PATTERN = /^subkit-rls\/\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}Z\.dump$/;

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

type Table = { schema: string; name: string };

async function protectedTables(tx: SQL): Promise<Table[]> {
  return tx`
    SELECT n.nspname AS schema, c.relname AS name
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind IN ('r', 'p') AND c.relforcerowsecurity
    ORDER BY 1, 2`;
}

async function liveCounts(tx: SQL, tables: Table[]): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  for (const table of tables) {
    const [row] = await tx`SELECT count(*)::bigint AS n FROM ${tx(table.schema)}.${tx(table.name)}`;
    counts.set(`${table.schema}.${table.name}`, Number(row.n));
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

function copyRows(text: string): number {
  let rows = 0;
  let inCopy = false;
  for (const line of text.split("\n")) {
    if (!inCopy && line.startsWith("COPY ")) inCopy = true;
    else if (inCopy && line === "\\.") inCopy = false;
    else if (inCopy) rows += 1;
  }
  return rows;
}

async function dumpCounts(file: string, tables: Table[]): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  for (const table of tables) {
    const text = await run(
      [
        "pg_restore",
        "--data-only",
        `--schema=${table.schema}`,
        `--table=${table.name}`,
        "--file=-",
        file,
      ],
      { PATH: process.env.PATH },
    );
    counts.set(`${table.schema}.${table.name}`, copyRows(text));
  }
  return counts;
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
  const file = `/tmp/${stamp}.dump`;
  const db = new SQL({ url, max: 1 });
  try {
    const reserved = await db.reserve();
    try {
      await reserved`BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY`;
      await reserved`SET LOCAL subkit.rls_scope = 'system'`;
      const [snapshot] = await reserved`SELECT pg_export_snapshot() AS id`;
      const tables = await protectedTables(reserved);
      const live = await liveCounts(reserved, tables);
      await run(
        [
          "pg_dump",
          "--format=custom",
          "--enable-row-security",
          `--snapshot=${snapshot.id}`,
          `--file=${file}`,
          `--dbname=${url}`,
        ],
        { PATH: process.env.PATH, PGOPTIONS: "-c subkit.rls_scope=system" },
      );
      await reserved`COMMIT`;
      const dumped = await dumpCounts(file, tables);
      const mismatches = [...live].filter(([table, n]) => dumped.get(table) !== n);
      if (tables.length === 0 || mismatches.length > 0) {
        throw new Error(
          `row check failed: ${JSON.stringify({ tables: tables.length, mismatches: mismatches.map(([t, n]) => ({ table: t, live: n, dump: dumped.get(t) })) })}`,
        );
      }
      const body = Bun.file(file);
      const key = `${PREFIX}${stamp}.dump`;
      await s3.write(key, body, { type: "application/octet-stream" }).catch((error: unknown) => {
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
          protected_tables: tables.length,
          protected_rows: [...live.values()].reduce((a, b) => a + b, 0),
          pruned: removed.length,
        }),
      );
    } finally {
      reserved.release();
    }
  } finally {
    await db.close();
    await Bun.file(file)
      .delete()
      .catch(() => undefined);
  }
}

main().catch((error: unknown) => {
  console.error(JSON.stringify({ ok: false, error: describe(error) }));
  process.exit(1);
});
