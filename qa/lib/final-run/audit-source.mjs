// Reads how audit entries say they were confirmed:
//   bun qa/lib/final-run/audit-source.mjs <audit id> …      (QA_DATABASE_URL from qa/lib/launcher.sh)
// GET /v1/audit-log lists the entries but not their `approval_source`; the journey finds an entry there with an
// independent key and this read-only query answers the stored value for exactly these ids.
import { SQL } from "bun";

const ids = process.argv.slice(2);
if (!ids.length || !ids.every((id) => /^[0-9a-f-]{36}$/.test(id))) {
  console.error("usage: QA_DATABASE_URL=… bun qa/lib/final-run/audit-source.mjs <audit id> …");
  process.exit(2);
}
const sql = new SQL({ url: process.env.QA_DATABASE_URL, max: 1, prepare: false });
try {
  const rows = await sql`SELECT id, action, metadata->>'approval_source' AS approval_source FROM subkit.audit_log WHERE id IN ${sql(ids)}`;
  process.stdout.write(JSON.stringify(rows.map(({ id, action, approval_source }) => ({ id, action, approval_source }))) + "\n");
} finally {
  await sql.close();
}
