import { S3Client, SQL } from "bun";

const PREFIX = "subkit-rls/";
const KEY_PATTERN = /^subkit-rls\/\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}Z\.tar$/;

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

type Table = { schema: string; name: string; file: string };

function quoteIdent(value: string): string {
  return `"${value.replaceAll('"', '""')}"`;
}

function qualified(table: Table): string {
  return `${quoteIdent(table.schema)}.${quoteIdent(table.name)}`;
}

async function protectedTables(tx: SQL): Promise<Table[]> {
  const rows: { schema: string; name: string }[] = await tx`
    SELECT n.nspname AS schema, c.relname AS name
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind IN ('r', 'p') AND c.relrowsecurity
    ORDER BY 1, 2`;
  return rows.map((row, index) => ({
    schema: row.schema,
    name: row.name,
    file: `data/${String(index + 1).padStart(4, "0")}.copy.gz`,
  }));
}

async function liveCounts(tx: SQL, tables: Table[]): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  for (const table of tables) {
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

function copyScript(snapshot: string, dir: string, tables: Table[]): string {
  const lines = [
    "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;",
    `SET TRANSACTION SNAPSHOT '${snapshot.replaceAll("'", "''")}';`,
    "SET LOCAL subkit.rls_scope = 'system';",
  ];
  for (const table of tables) {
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
      const tables = await protectedTables(reserved);
      const live = await liveCounts(reserved, tables);
      await run(
        [
          "pg_dump",
          "--format=custom",
          "--enable-row-security",
          `--snapshot=${snapshot.id}`,
          ...tables.map((table) => `--exclude-table-data=${qualified(table)}`),
          `--file=${dir}/schema.dump`,
          `--dbname=${url}`,
        ],
        env,
      );
      await Bun.write(`${dir}/copy.sql`, copyScript(snapshot.id, dir, tables));
      await run(
        ["psql", "-X", "-q", "-v", "ON_ERROR_STOP=1", `--dbname=${url}`, `--file=${dir}/copy.sql`],
        env,
      );
      await reserved`COMMIT`;
      const dumped = new Map<string, number>();
      for (const table of tables) dumped.set(table.file, await fileRows(`${dir}/${table.file}`));
      const mismatches = tables.filter((table) => dumped.get(table.file) !== live.get(table.file));
      if (tables.length === 0 || mismatches.length > 0) {
        throw new Error(
          `row check failed: ${JSON.stringify({ tables: tables.length, mismatches: mismatches.map((t) => ({ table: `${t.schema}.${t.name}`, live: live.get(t.file), dump: dumped.get(t.file) })) })}`,
        );
      }
      await Bun.write(
        `${dir}/manifest.json`,
        JSON.stringify(
          {
            created_at: new Date().toISOString(),
            schema_dump: "schema.dump",
            tables: tables.map((t) => ({
              schema: t.schema,
              name: t.name,
              file: t.file,
              rows: live.get(t.file),
            })),
          },
          null,
          2,
        ),
      );
      await Bun.file(`${dir}/copy.sql`).delete();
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
    await run(["rm", "-rf", dir, archive], env).catch(() => undefined);
  }
}

main().catch((error: unknown) => {
  console.error(JSON.stringify({ ok: false, error: describe(error) }));
  process.exit(1);
});
