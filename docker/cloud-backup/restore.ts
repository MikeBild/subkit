const BACKSLASH_DOT = "\\.";

type Manifest = {
  format: string;
  marker: string;
  migration: string | null;
  tables: { index: number; schema: string; name: string; rows: number }[];
  sequences: { schema: string; name: string; last_value: string; is_called: boolean }[];
};

function quoteIdent(value: string): string {
  return `"${value.replaceAll('"', '""')}"`;
}

function quoteLiteral(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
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

async function main(): Promise<void> {
  const [manifestPath, dataPath] = process.argv.slice(2);
  const url = process.env.RESTORE_DATABASE_URL;
  if (!manifestPath || !dataPath || !url)
    throw new Error("usage: RESTORE_DATABASE_URL=… bun restore.ts <manifest.json> <data.copy.gz>");
  const manifest: Manifest = await Bun.file(manifestPath).json();
  if (manifest.format !== "subkit-copy-stream-v1")
    throw new Error(`unsupported format ${manifest.format}`);
  const proc = Bun.spawn(
    ["psql", "-X", "-q", "-v", "ON_ERROR_STOP=1", `--dbname=${url}`, "--file=-"],
    { env: { PATH: process.env.PATH }, stdin: "pipe", stdout: "inherit", stderr: "inherit" },
  );
  const sink = proc.stdin;
  sink.write("BEGIN;\nSET LOCAL session_replication_role = replica;\n");
  const data = Bun.file(dataPath).stream().pipeThrough(new DecompressionStream("gzip"));
  let open = false;
  let expected = 0;
  let pending = 0;
  for await (const line of lines(data)) {
    if (line.startsWith(manifest.marker)) {
      const index = Number(line.slice(manifest.marker.length));
      if (index !== expected) throw new Error(`stream out of order at ${index}`);
      const table = manifest.tables[index];
      if (open) sink.write(`${BACKSLASH_DOT}\n`);
      sink.write(`COPY ${quoteIdent(table.schema)}.${quoteIdent(table.name)} FROM STDIN;\n`);
      open = true;
      expected += 1;
      continue;
    }
    pending += await sink.write(`${line}\n`);
    if (pending > 1 << 20) {
      await sink.flush();
      pending = 0;
    }
  }
  if (open) sink.write(`${BACKSLASH_DOT}\n`);
  if (expected !== manifest.tables.length)
    throw new Error(`data has ${expected} of ${manifest.tables.length} tables`);
  sink.write("\\o /dev/null\n");
  for (const seq of manifest.sequences) {
    sink.write(
      `SELECT setval(${quoteLiteral(`${quoteIdent(seq.schema)}.${quoteIdent(seq.name)}`)}, ${BigInt(seq.last_value)}, ${seq.is_called});\n`,
    );
  }
  sink.write("COMMIT;\n");
  await sink.end();
  const code = await proc.exited;
  if (code !== 0) throw new Error(`psql exited with ${code}`);
  console.log(
    JSON.stringify({
      ok: true,
      migration: manifest.migration,
      tables: manifest.tables.length,
      rows: manifest.tables.reduce((a, t) => a + t.rows, 0),
      sequences: manifest.sequences.length,
    }),
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
