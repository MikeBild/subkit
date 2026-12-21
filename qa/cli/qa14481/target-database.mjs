// A second, empty database on the same PostgreSQL server for the package journey's target workspace (Bun only).
//   bun target-database.mjs create <evidence.json>   prints the target database URL
//   bun target-database.mjs drop <evidence.json>
// Reads QA_DATABASE_URL (the launcher's database); the sibling is named after it with a fixed suffix, so a
// leftover of an earlier run is replaced, never joined. Only this sibling is created or dropped.
import { SQL } from "bun";
import { writeFileSync } from "node:fs";

const [action, evidence] = process.argv.slice(2);
const source = process.env.QA_DATABASE_URL;
if (!["create", "drop"].includes(action) || !evidence || !source) {
  console.error("usage: QA_DATABASE_URL=… bun target-database.mjs create|drop <evidence.json>");
  process.exit(2);
}
const url = new URL(source);
const name = `${decodeURIComponent(url.pathname.slice(1)) || "postgres"}_qa14481_target`;
const quoted = `"${name.replaceAll('"', '""')}"`;
const target = new URL(source);
target.pathname = "/" + encodeURIComponent(name);
const sql = new SQL({ url: source, max: 1, prepare: false });
try {
  await sql.unsafe(`DROP DATABASE IF EXISTS ${quoted} WITH (FORCE)`);
  if (action === "create") await sql.unsafe(`CREATE DATABASE ${quoted}`);
  const [{ count }] = await sql.unsafe("SELECT count(*)::int AS count FROM pg_database WHERE datname = $1", [name]);
  writeFileSync(evidence, JSON.stringify({ database: "target sibling", action, remaining: count }) + "\n");
  if (count !== (action === "create" ? 1 : 0)) process.exit(1);
  if (action === "create") process.stdout.write(target.toString() + "\n");
} finally {
  await sql.close();
}
