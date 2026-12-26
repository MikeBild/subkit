import { SQL } from "bun";

const FORMAT = "subkit-copy-stream-v2";
const END_OF_DATA = "\\.";

type Manifest = {
  format: string;
  marker: string;
  migration: string | null;
  tables: { index: number; schema: string; name: string; rows: number; columns: string[] }[];
  sequences: { schema: string; name: string; last_value: string; is_called: boolean }[];
};

type ForeignKey = { schema: string; table: string; name: string; definition: string };

function quoteIdent(value: string): string {
  return `"${value.replaceAll('"', '""')}"`;
}

function quoteLiteral(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

function qualified(item: { schema: string; name: string }): string {
  return `${quoteIdent(item.schema)}.${quoteIdent(item.name)}`;
}

async function* lines(stream: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const decoder = new TextDecoder();
  let carry = "";
  for await (const chunk of stream) {
    carry += decoder.decode(chunk, { stream: true });
    let end = carry.indexOf("\n");
    while (end !== -1) {
      yield carry.slice(0, end);
      carry = carry.slice(end + 1);
      end = carry.indexOf("\n");
    }
  }
  carry += decoder.decode();
  if (carry.length > 0) throw new Error("data ends mid-line");
}

async function foreignKeys(url: string, schemas: string[]): Promise<ForeignKey[]> {
  const db = new SQL({ url, max: 1 });
  try {
    return await db`
      SELECT n.nspname AS schema, c.relname AS table, k.conname AS name,
             pg_get_constraintdef(k.oid) AS definition
      FROM pg_constraint k
      JOIN pg_class c ON c.oid = k.conrelid
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE k.contype = 'f' AND k.conparentid = 0 AND n.nspname = ANY(${schemas})
      ORDER BY 1, 2, 3`;
  } finally {
    await db.close();
  }
}

class Writer {
  private pending = 0;
  constructor(private readonly sink: Bun.FileSink) {}
  async line(text: string): Promise<void> {
    this.pending += await this.sink.write(`${text}\n`);
    if (this.pending > 1 << 20) {
      await this.sink.flush();
      this.pending = 0;
    }
  }
}

async function main(): Promise<void> {
  const [manifestPath, dataPath] = process.argv.slice(2);
  const url = process.env.RESTORE_DATABASE_URL;
  if (!manifestPath || !dataPath || !url)
    throw new Error("usage: RESTORE_DATABASE_URL=… bun restore.ts <manifest.json> <data.copy.gz>");
  const manifest: Manifest = await Bun.file(manifestPath).json();
  if (manifest.format !== FORMAT) throw new Error(`unsupported format ${manifest.format}`);
  const schemas = [...new Set(manifest.tables.map((t) => t.schema))];
  const keys = await foreignKeys(url, schemas);
  const proc = Bun.spawn(
    ["psql", "-X", "-q", "-v", "ON_ERROR_STOP=1", `--dbname=${url}`, "--file=-"],
    { env: { PATH: process.env.PATH }, stdin: "pipe", stdout: "ignore", stderr: "inherit" },
  );
  const out = new Writer(proc.stdin);
  await out.line("BEGIN;");
  await out.line("SET LOCAL subkit.rls_scope = 'system';");
  for (const key of keys)
    await out.line(
      `ALTER TABLE ${quoteIdent(key.schema)}.${quoteIdent(key.table)} DROP CONSTRAINT ${quoteIdent(key.name)};`,
    );
  await out.line(`TRUNCATE ${manifest.tables.map(qualified).join(", ")};`);
  for (const table of manifest.tables)
    await out.line(`ALTER TABLE ${qualified(table)} DISABLE TRIGGER USER;`);
  const data = Bun.file(dataPath).stream().pipeThrough(new DecompressionStream("gzip"));
  let current: Manifest["tables"][number] | null = null;
  const finish = async () => {
    if (!current) return;
    const columns = current.columns.map(quoteIdent).join(", ");
    await out.line(END_OF_DATA);
    await out.line(
      `INSERT INTO ${qualified(current)} (${columns}) OVERRIDING SYSTEM VALUE SELECT ${columns} FROM subkit_restore_stage;`,
    );
    await out.line("DROP TABLE subkit_restore_stage;");
  };
  let expected = 0;
  for await (const line of lines(data)) {
    if (line.startsWith(manifest.marker)) {
      const index = Number(line.slice(manifest.marker.length));
      if (index !== expected) throw new Error(`stream out of order at ${index}`);
      await finish();
      current = manifest.tables[index];
      const columns = current.columns.map(quoteIdent).join(", ");
      await out.line(
        `CREATE TEMP TABLE subkit_restore_stage ON COMMIT DROP AS SELECT ${columns} FROM ${qualified(current)} WITH NO DATA;`,
      );
      await out.line(`COPY subkit_restore_stage (${columns}) FROM STDIN;`);
      expected += 1;
      continue;
    }
    await out.line(line);
  }
  await finish();
  if (expected !== manifest.tables.length)
    throw new Error(`data has ${expected} of ${manifest.tables.length} tables`);
  for (const table of manifest.tables)
    await out.line(`ALTER TABLE ${qualified(table)} ENABLE TRIGGER USER;`);
  for (const key of keys)
    await out.line(
      `ALTER TABLE ${quoteIdent(key.schema)}.${quoteIdent(key.table)} ADD CONSTRAINT ${quoteIdent(key.name)} ${key.definition};`,
    );
  for (const seq of manifest.sequences)
    await out.line(
      `SELECT setval(${quoteLiteral(qualified(seq))}, ${BigInt(seq.last_value)}, ${seq.is_called});`,
    );
  await out.line("COMMIT;");
  await proc.stdin.end();
  const code = await proc.exited;
  if (code !== 0) throw new Error(`psql exited with ${code}`);
  console.log(
    JSON.stringify({
      ok: true,
      migration: manifest.migration,
      tables: manifest.tables.length,
      rows: manifest.tables.reduce((a, t) => a + t.rows, 0),
      sequences: manifest.sequences.length,
      foreign_keys: keys.length,
    }),
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
