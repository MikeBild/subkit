# QA-14478 design

All changes stay under `qa/` (plus this design note), as the approved scope requires.
One launcher suite `launcher-qa14478-mcp` in `qa/journeys/catalog.json`, harness in
`qa/mcp/qa14478/`, following the QA-14473 and QA-14474 launcher pattern.

- `local.sh`: the QA-14474 launcher shell. It reuses the QA-14473 PostgreSQL and
  object-storage readiness probes (exit 77 and a blocked receipt per selected journey); the
  signed release pin, isolation and teardown stay with `qa/lib/launcher.sh`;
  `qa/mcp/qa5/verify.py` checks the Engine request log.
- `journey.mjs`: bootstraps a server-mode Engine and creates three separate people: the
  fixture writer (owner), an MCP app administrator (`mcp:admin`) and an independent HTTP
  administrator. Keys are redacted from receipts.
- `cases.mjs`: `exercise(index, ports)` does I/O only through injected ports (`request` as
  writer or admin, `mcp`, `wait`) and records observations; `judge(index, actual)` is the
  pure verdict. Every judged HTTP readback runs as the independent administrator.

A synthetic app follows the onboarding guide (`onboard-an-app`, steps 2 to 4): a `products`
entry and an assistant workflow with the app's `product_id`; the app is shown once that
workflow exists. Expectations come from the catalog criteria and readback shapes, the
onboarding guide (readiness checks, "a failing check prints its next action", provider
entries live in `auth.providers`) and the OpenAPI app schemas:

1. Updated budget bucket: after a `products` edit that moves only the edited app to a new
   bucket, reopened MCP `get_app` and HTTP `GET /v1/apps/{id}` show the new bucket; the
   neighbouring app keeps its bucket and full settings in MCP and HTTP.
2. Missing sign-in: for the app without a provider, MCP `get_app` reports
   `sign_in_provider` failing with a message and a next action naming `auth.providers`,
   HTTP reports the same check, the app is not ready, MCP `list_apps` and HTTP `GET /v1/apps`
   list the same failing checks including `sign_in_provider`; the sibling app with an
   `oidc_bearer` provider passes the check with no next action.
3. New app users: right after creation, MCP `get_app`, MCP `list_apps`, HTTP
   `GET /v1/apps/{id}` and `GET /v1/apps` report `{count: 0, last_seen_at: null}` and
   `GET /v1/identity/users?product_id=` lists nobody, although the workspace has members.

Setup waits (settings activate asynchronously) poll only until the app is configured;
reopening after the edit polls up to 30 s and the last view is judged. Unexpected errors
fail; an unreachable Engine or timeouts block.

Tests: in-memory ports with one fault per documented behaviour plus catalog registration and
individual selection (`qa/runner/qa14478.test.mjs`), and the blocked prerequisite guards of
`local.sh` (`qa/runner/qa14478-prerequisites.test.ts`). Live proof:
`bun qa/runner/cli.ts run --target main --only <id>` for each id with the job's PostgreSQL
and S3.
