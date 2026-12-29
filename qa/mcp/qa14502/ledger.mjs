// QA-14502: writes the synthetic persisted LLM usage ledger of the cache-savings journey.
//   bun qa/mcp/qa14502/ledger.mjs < rows.json      (QA_DATABASE_URL from qa/lib/launcher.sh)
// rows.json: {tenant_id, user_id, rows: [{created_at, model, prompt_tokens, completion_tokens, cache_read_tokens}]}
// Inserts exactly these rows in one transaction and prints {inserted}. It touches no other table.
import { SQL } from "bun";

const input = JSON.parse(await Bun.stdin.text());
const sql = new SQL({ url: process.env.QA_DATABASE_URL, max: 1, prepare: false });
try {
  // The Engine keeps its tables in the schema `subkit`; older releases used `public`.
  // The schema comes from the catalog: `regclass::text` omits it when it is on the search_path.
  const [found] = await sql`SELECT n.nspname AS schema FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.oid = coalesce(to_regclass('subkit.llm_usage'), to_regclass('public.llm_usage'))`;
  if (!found) throw new Error("the Engine database has no llm_usage table");
  const table = `${found.schema}.llm_usage`;
  const values = input.rows.map((row) => ({
    tenant_id: input.tenant_id, user_id: input.user_id, actor_type: "user", flow: "converse", model: row.model,
    prompt_tokens: row.prompt_tokens, completion_tokens: row.completion_tokens,
    total_tokens: row.prompt_tokens + row.completion_tokens, cache_read_tokens: row.cache_read_tokens,
    result: "success", created_at: row.created_at,
    month_bucket: Number(row.created_at.slice(0, 4) + row.created_at.slice(5, 7)),
  }));
  const inserted = await sql.begin(async (tx) => (await tx`INSERT INTO ${tx(found.schema)}.llm_usage ${tx(values)} RETURNING id`).length);
  process.stdout.write(JSON.stringify({ inserted, table }) + "\n");
} finally {
  await sql.close();
}
