// QA-14484: read-only caller budget ledger query for the journey's own product IDs.
//   bun qa/cockpit/qa14484/ledger.mjs <product id>...   (QA_DATABASE_URL from qa/lib/launcher.sh)
// Prints the rows as JSON. The transaction is READ ONLY and rolled back; it never changes data.
import { SQL } from "bun";

const products = process.argv.slice(2);
const sql = new SQL({ url: process.env.QA_DATABASE_URL, max: 1, prepare: false });
try {
  const rows = await sql.begin("read only", tx =>
    tx`SELECT product_id, bucket, principal_id::text AS principal_id, unit_key, state, metered, billable,
         charged_execution_id::text AS charged_execution_id
       FROM subkit.caller_budget_units WHERE product_id IN ${sql(products)} ORDER BY product_id, unit_key`);
  process.stdout.write(JSON.stringify(rows) + "\n");
} finally {
  await sql.close();
}
