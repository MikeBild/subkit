// Empties an external PostgreSQL database for one journey run (Bun only: uses the built-in Bun.SQL).
//   bun qa/lib/reset-database.mjs <evidence.json>     reads QA_EXTERNAL_DATABASE_URL
// Drops every non-system schema the role owns and recreates `public`, then counts what is left. The database
// itself belongs to the caller (the sofakit factory binds one per issue); it is never dropped.
import { SQL } from "bun";
import { writeFileSync } from "node:fs";

const evidence = process.argv[2];
const url = process.env.QA_EXTERNAL_DATABASE_URL;
if (!evidence || !url) {
  console.error("usage: QA_EXTERNAL_DATABASE_URL=… bun qa/lib/reset-database.mjs <evidence.json>");
  process.exit(2);
}
const SYSTEM = "nspname NOT LIKE 'pg\\_%' AND nspname <> 'information_schema'";
// Only what this role owns: a managed database may carry platform schemas the job cannot drop.
const OWNED = "pg_has_role(nspowner, 'MEMBER')";
const sql = new SQL({ url, max: 1, prepare: false });
try {
  const schemas = (await sql.unsafe(`SELECT nspname FROM pg_namespace WHERE ${SYSTEM} AND ${OWNED}`)).map((r) => r.nspname);
  for (const name of schemas) await sql.unsafe(`DROP SCHEMA "${name.replaceAll('"', '""')}" CASCADE`);
  await sql.unsafe("CREATE SCHEMA IF NOT EXISTS public");
  await sql.unsafe("GRANT USAGE ON SCHEMA public TO PUBLIC");
  const [{ count }] = await sql.unsafe(
    `SELECT count(*)::int AS count FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE ${SYSTEM.replaceAll("nspname", "n.nspname")} AND pg_has_role(c.relowner, 'MEMBER')`);
  writeFileSync(evidence, JSON.stringify({ database: "external", dropped_schemas: schemas.length, remaining_relations: count }) + "\n");
  if (count !== 0) process.exit(1);
} finally {
  await sql.close();
}
