# QA-14502 design

All changes stay under `qa/` (plus this note). One launcher suite `launcher-qa14502-mcp` in
`qa/journeys/catalog.json`, harness in `qa/mcp/qa14502/`, built from the QA-14501 cli launcher (signed CLI behind a
recording proxy) and the QA-14499 mcp launcher (MCP client, `server.public_base_url` wait, Cockpit session). The
exploratory sources the catalog pointed at (`qa/personas/journeys.mjs`, `qa/usage-series/journey.mjs`) stay as they
are; their expectations are reused against a server-mode Engine with a separately invited reader.

- `local.sh`: the QA-14501 launcher shell (PostgreSQL and object-storage readiness, exit 77 with a blocked receipt,
  release pin, `qa_launcher_prepare_cli`, teardown through `qa/lib/launcher.sh`, Engine-log check through
  `qa/mcp/qa5/verify.py`).
- `journey.mjs`: people and ports. The owner acts through the CLI, MCP (product-mode key without an MCP scope;
  admin-mode key with `mcp:admin`, which `promote_connector` needs, `tools-list-catalog-snapshot.test.ts`) and the
  Cockpit session; the invited administrator is the independent HTTP reader.
- `ledger.mjs`: the "synthetic persisted ledger" of journey 2, inserted into `subkit.llm_usage` as the usage-series
  harness does; there is no public interface that writes priced cache reads with the mock LLM.
- `cases.mjs`: `exercise(index, ports)` does I/O only through injected ports; `judge(index, seen)` is the pure verdict.

Expectations:

1. `persona-cli-mcp-reader` (catalog criterion and readback "identical execution ID, workflow ID and succeeded
   state"): CLI `executions get --json` and MCP `get_execution` equal the reader's `GET /v1/executions/{id}`; neither
   names the neighbouring run or workflow.
2. `usage-reconcile-effective-cache-savings-across-mcp-http-cli` (`status-and-capabilities.md` get_llm_usage:
   `cost` is "the same object `GET /v1/stats/llm` returns", `cache_savings` "what cache reads saved against the full
   input price"): formula, HTTP, CLI and MCP give 1.00 USD / 0.40 USD saved and 1.40 USD / 0 for the control.
3. `chat-first-19-standalone-promote-outside-an-approval-asks` (`when-subkit-asks.en.md`: "Allow once permits
   exactly this one call. The client then calls `confirm_tool_call` to run it."): `needs_confirm` with an approval
   link and `tool_call_id`; only in `dev` before; one Allow once on the approval page (the Cockpit's portal,
   form-encoded with the page's CSRF token) and the documented `confirm_tool_call`; then in `prod`, and the
   tool call's audit holds one `approval.granted` whose `actor_id` is the owner. The product names test `dev` and
   production `prod`.

Observed on main (local release `v14.19.0-main.4106e165bc14`): all three journeys pass; the Engine-log check found no
missing or unexpected call and exactly the two claimed executions.

## Tests

- `qa/runner/qa14502.test.mjs`: catalog registration and `--only` selection (AC-1..AC-4), English journey text,
  the formula, and `exercise` + `judge` against an in-memory Engine, CLI and MCP with one fault per criterion.
- `qa/runner/qa14502-prerequisites.test.ts`: `local.sh` without PostgreSQL or object storage writes a blocked
  receipt and exits 77 (edge case).

## Parts

One part.
