import { rm, stat, utimes, writeFile } from "node:fs/promises";
import { S3Client, SQL } from "bun";

const PREFIX = "subkit-rls/";
const MANIFEST_PATTERN = /^subkit-rls\/(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}Z)\.manifest\.json$/;
const SYSTEM_SCHEMAS = ["pg_catalog", "information_schema"];
const MARKER = "\\.subkit ";
const NEWLINE = 10;
const BACKSLASH = 92;
const DOT = 46;
const DAY_MS = 86_400_000;
const HEALTH_FILE = process.env.BACKUP_HEALTH_FILE || "/tmp/backup-ok";
const FRESH_HOURS = Number(process.env.BACKUP_FRESH_HOURS || "26");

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

type Table = { index: number; schema: string; name: string; rls: boolean; columns: string[] };
type Sequence = { schema: string; name: string; last_value: string; is_called: boolean };

function quoteIdent(value: string): string {
  return `"${value.replaceAll('"', '""')}"`;
}

async function tables(tx: SQL): Promise<Table[]> {
  const rows: {
    schema: string;
    name: string;
    rls: boolean;
    readable: boolean;
    columns: string[];
  }[] = await tx`
    SELECT n.nspname AS schema, c.relname AS name, c.relrowsecurity AS rls,
           has_table_privilege(c.oid, 'SELECT') AS readable,
           ARRAY(SELECT a.attname::text FROM pg_attribute a
                 WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
                   AND a.attgenerated = ''
                 ORDER BY a.attnum) AS columns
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
    index,
    schema: row.schema,
    name: row.name,
    rls: row.rls,
    columns: row.columns,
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

async function liveCounts(tx: SQL, list: Table[]): Promise<number[]> {
  const counts: number[] = [];
  for (const table of list) {
    const [row] = await tx`SELECT count(*)::bigint AS n FROM ${tx(table.schema)}.${tx(table.name)}`;
    counts.push(Number(row.n));
  }
  return counts;
}

function copyScript(snapshot: string, list: Table[]): string {
  const lines = [
    "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;",
    `SET TRANSACTION SNAPSHOT '${snapshot.replaceAll("'", "''")}';`,
    "SET LOCAL subkit.rls_scope = 'system';",
  ];
  for (const table of list) {
    lines.push(`\\echo '${MARKER.replaceAll("\\", "\\\\")}${table.index}'`);
    lines.push(
      `\\copy (SELECT ${table.columns.map(quoteIdent).join(", ")} FROM ${quoteIdent(table.schema)}.${quoteIdent(table.name)}) TO STDOUT`,
    );
  }
  lines.push("COMMIT;");
  return `${lines.join("\n")}\n`;
}

class RowCounter {
  readonly rows: number[];
  private current = -1;
  private lineStart = true;
  private head: number[] = [];

  constructor(size: number) {
    this.rows = new Array(size).fill(0);
  }

  push(chunk: Uint8Array): void {
    let offset = 0;
    while (offset < chunk.length) {
      const end = chunk.indexOf(NEWLINE, offset);
      const stop = end === -1 ? chunk.length : end;
      if (this.lineStart || this.head.length > 0) {
        for (let i = offset; i < stop && this.head.length < 32; i++) this.head.push(chunk[i]);
      }
      this.lineStart = false;
      if (end === -1) return;
      this.endLine();
      offset = end + 1;
    }
  }

  private endLine(): void {
    const head = this.head;
    this.head = [];
    this.lineStart = true;
    if (head[0] === BACKSLASH && head[1] === DOT) {
      const text = String.fromCharCode(...head);
      if (!text.startsWith(MARKER)) throw new Error(`unexpected stream line ${text}`);
      const index = Number(text.slice(MARKER.length));
      if (index !== this.current + 1) throw new Error(`stream out of order at ${index}`);
      this.current = index;
      return;
    }
    if (this.current < 0) throw new Error("data before the first table marker");
    this.rows[this.current] += 1;
  }

  finish(): void {
    if (!this.lineStart || this.head.length > 0) throw new Error("stream ended mid-line");
    if (this.current !== this.rows.length - 1)
      throw new Error(`stream ended after table ${this.current + 1} of ${this.rows.length}`);
  }
}

async function exportStream(
  url: string,
  script: string,
  s3: S3Client,
  key: string,
  counter: RowCounter,
): Promise<number> {
  const proc = Bun.spawn(
    ["psql", "-X", "-q", "-v", "ON_ERROR_STOP=1", `--dbname=${url}`, "--file=-"],
    { env: { PATH: process.env.PATH }, stdin: new Blob([script]), stdout: "pipe", stderr: "pipe" },
  );
  const stderr = new Response(proc.stderr).text();
  const gzip = new CompressionStream("gzip");
  const input = gzip.writable.getWriter();
  const sink = s3
    .file(key)
    .writer({ partSize: 16 * 1024 * 1024, retry: 3, type: "application/gzip" });
  let bytes = 0;
  const upload = (async () => {
    for await (const chunk of gzip.readable) {
      bytes += chunk.byteLength;
      await sink.write(chunk);
    }
    await sink.end();
  })();
  try {
    for await (const chunk of proc.stdout) {
      counter.push(chunk);
      await input.write(chunk);
    }
    const code = await proc.exited;
    if (code !== 0)
      throw new Error(`psql exited with ${code}: ${(await stderr).trim().slice(-2000)}`);
    counter.finish();
    await input.close();
    await upload;
  } catch (error) {
    proc.kill();
    await input.abort(error).catch(() => undefined);
    await upload.catch(() => undefined);
    throw error;
  }
  return bytes;
}

async function prune(s3: S3Client, keepDays: number, current: string): Promise<string[]> {
  const listed = await s3.list({ prefix: PREFIX, maxKeys: 1000 });
  const cutoff = Date.now() - keepDays * DAY_MS;
  const removed = (listed.contents ?? [])
    .map((entry) => MANIFEST_PATTERN.exec(entry.key)?.[1])
    .filter((stamp): stamp is string => stamp !== undefined)
    .filter((stamp) => stamp !== current && stampTime(stamp) < cutoff)
    .sort();
  for (const stamp of removed) {
    await s3.delete(`${PREFIX}${stamp}.manifest.json`);
    await s3.delete(`${PREFIX}${stamp}.copy.gz`);
  }
  return removed;
}

async function latestBackup(s3: S3Client): Promise<string | null> {
  const listed = await s3.list({ prefix: PREFIX, maxKeys: 1000 });
  const stamps = (listed.contents ?? [])
    .map((entry) => MANIFEST_PATTERN.exec(entry.key)?.[1])
    .filter((stamp): stamp is string => stamp !== undefined)
    .sort();
  return stamps.at(-1) ?? null;
}

function stampTime(stamp: string): number {
  return Date.parse(stamp.replace(/T(\d{2})-(\d{2})-(\d{2})Z$/, "T$1:$2:$3Z"));
}

async function backupOnce(minHours: number): Promise<string> {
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
  const dataKey = `${PREFIX}${stamp}.copy.gz`;
  const manifestKey = `${PREFIX}${stamp}.manifest.json`;
  const db = new SQL({ url, max: 1 });
  let uploaded = false;
  try {
    await db`SELECT 1`;
    const latest = await latestBackup(s3);
    if (latest !== null && Date.now() - stampTime(latest) < minHours * 3_600_000) {
      console.log(JSON.stringify({ ok: true, skipped: true, latest }));
      return latest;
    }
    const reserved = await db.reserve();
    try {
      await reserved`BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY`;
      await reserved`SET LOCAL subkit.rls_scope = 'system'`;
      const [snapshot] = await reserved`SELECT pg_export_snapshot() AS id`;
      const list = await tables(reserved);
      const seqs = await sequences(reserved);
      const tag = await migration(reserved);
      const live = await liveCounts(reserved, list);
      if (list.length === 0) throw new Error("no tables found");
      const counter = new RowCounter(list.length);
      uploaded = true;
      const bytes = await exportStream(url, copyScript(snapshot.id, list), s3, dataKey, counter);
      await reserved`COMMIT`;
      const mismatches = list.filter((t) => counter.rows[t.index] !== live[t.index]);
      if (mismatches.length > 0) {
        throw new Error(
          `row check failed: ${JSON.stringify(mismatches.map((t) => ({ table: `${t.schema}.${t.name}`, live: live[t.index], dump: counter.rows[t.index] })))}`,
        );
      }
      const stored = await s3.stat(dataKey);
      if (stored.size !== bytes)
        throw new Error(`upload size mismatch: ${stored.size} != ${bytes}`);
      await s3.write(
        manifestKey,
        JSON.stringify(
          {
            format: "subkit-copy-stream-v2",
            created_at: new Date().toISOString(),
            data: dataKey,
            data_bytes: bytes,
            marker: MARKER,
            migration: tag,
            tables: list.map((t) => ({
              index: t.index,
              schema: t.schema,
              name: t.name,
              rls: t.rls,
              columns: t.columns,
              rows: live[t.index],
            })),
            sequences: seqs,
          },
          null,
          2,
        ),
        { type: "application/json" },
      );
      uploaded = false;
      const removed =
        process.env.BACKUP_PRUNE === "0"
          ? []
          : await prune(s3, Number(process.env.BACKUP_KEEP_DAYS || "14"), stamp);
      console.log(
        JSON.stringify({
          ok: true,
          key: manifestKey,
          bytes,
          migration: tag,
          tables: list.length,
          rls_tables: list.filter((t) => t.rls).length,
          rows: live.reduce((a, b) => a + b, 0),
          sequences: seqs.length,
          pruned: removed.length,
        }),
      );
      return stamp;
    } finally {
      reserved.release();
    }
  } finally {
    await db.close();
    if (uploaded) await s3.delete(dataKey).catch(() => undefined);
  }
}

function nextRun(now: Date, at: string): Date {
  const [hours, minutes] = at.split(":").map(Number);
  const next = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), hours, minutes),
  );
  if (next.getTime() <= now.getTime()) next.setUTCDate(next.getUTCDate() + 1);
  return next;
}

async function markHealthy(stamp: string): Promise<void> {
  const time = new Date(stampTime(stamp));
  await rm(HEALTH_FILE, { force: true });
  await writeFile(HEALTH_FILE, `${stamp}\n`, { flag: "wx", mode: 0o600 });
  await utimes(HEALTH_FILE, time, time);
}

async function fresh(): Promise<boolean> {
  const info = await stat(HEALTH_FILE).catch(() => null);
  return info !== null && Date.now() - info.mtimeMs < FRESH_HOURS * 3_600_000;
}

function serveHealth(port: number): void {
  Bun.serve({
    hostname: "0.0.0.0",
    port,
    async fetch(request) {
      if (new URL(request.url).pathname !== "/ready") return new Response(null, { status: 404 });
      return (await fresh())
        ? new Response("fresh\n", { status: 200 })
        : new Response("stale\n", { status: 503 });
    },
  });
}

async function guarded(minHours: number): Promise<void> {
  try {
    await markHealthy(await backupOnce(minHours));
  } catch (error: unknown) {
    await rm(HEALTH_FILE, { force: true });
    console.error(JSON.stringify({ ok: false, error: describe(error) }));
  }
}

async function daemon(minInterval: number): Promise<void> {
  const at = process.env.BACKUP_AT || "02:30";
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(at)) throw new Error(`invalid BACKUP_AT ${at}`);
  serveHealth(Number(process.env.BACKUP_HEALTH_PORT || "8080"));
  await guarded(Number(process.env.BACKUP_CATCH_UP_HOURS || "26"));
  for (;;) {
    const next = nextRun(new Date(), at);
    console.log(JSON.stringify({ next_run: next.toISOString() }));
    await Bun.sleep(Math.max(0, next.getTime() - Date.now()));
    await guarded(minInterval);
  }
}

const minInterval = Number(process.env.BACKUP_MIN_INTERVAL_HOURS || "6");
const run = process.argv.includes("--daemon")
  ? daemon(minInterval)
  : backupOnce(process.argv.includes("--force") ? 0 : minInterval);
run.catch((error: unknown) => {
  console.error(JSON.stringify({ ok: false, error: describe(error) }));
  process.exit(1);
});
