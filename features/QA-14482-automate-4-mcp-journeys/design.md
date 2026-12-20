# QA-14482 design

All changes stay under `qa/` (plus this design note), as the approved scope requires.
One launcher suite `launcher-qa14482-mcp` in `qa/journeys/catalog.json`, harness in
`qa/mcp/qa14482/`, following the QA-14478 launcher pattern.

- `local.sh`: the QA-14478 launcher shell. It reuses the QA-14473 PostgreSQL and
  object-storage readiness probes (exit 77 and a blocked receipt per selected journey); the
  signed release pin, isolation and teardown stay with `qa/lib/launcher.sh`;
  `qa/mcp/qa5/verify.py` checks the Engine request log.
- `journey.mjs`: bootstraps a server-mode Engine and creates five separate people: the fixture
  writer (owner), an MCP app administrator (`mcp:admin`), an independent HTTP administrator,
  an MCP workspace member and an independent HTTP member reader. Keys are redacted from
  receipts.
- `cases.mjs`: `exercise(index, ports)` does I/O only through injected ports (`request` as a
  named principal, `mcp`, `resources` for the MCP resource picker, `wait`) and records
  observations; `judge(index, actual)` is the pure verdict. Every judged HTTP readback runs as
  the case's independent person, never as the fixture writer.

Expectations come from the catalog criteria and their recorded readback shapes, the
onboarding guide (an app is a `products` entry plus its assistant workflow; sign-in providers
live in `auth.providers` with a `product_id`), the OpenAPI app and connector schemas and the
`get_connector` tool contract (`placeholders.config` lists the `${connector.<slug>.config.*}`
tokens wired in the connector's environment):

1. Sign-in provider by product: two apps, an `oidc_bearer` provider only for the east app.
   MCP `get_app` and HTTP `GET /v1/apps/{id}` list exactly that provider for east and none for
   west; MCP `list_apps` and HTTP `GET /v1/apps` report `sign_in_count` 1 and 0.
2. Assistant marker: east has its assistant and a second (non-assistant) workflow, west only
   its assistant. MCP and HTTP list east's two workflows with `is_assistant` true only for the
   configured assistant, west only its own assistant, and both inventories count 2 and 1.
3. Config placeholders: a connector without config and a control with
   `config: {timeout_ms: 4000}`. As the member, MCP `get_connector` lists no config tokens for
   the blank connector and exactly `${connector.<slug>.config.timeout_ms}` for the control;
   the independent member reader sees `config` `{}` and `{timeout_ms: 4000}` over HTTP. The
   journey's "confirmation metrics" wording has no criterion, so nothing is judged on it.
4. Picker forgets a deleted destination: two connectors appear in the member's MCP
   `resources/list` (all pages); after the writer deletes one (204), the same session and a
   freshly opened MCP session no longer list it but still list the sibling; the independent
   member reader gets 404 `not_found` for the deleted one and 200 for the sibling.

Setup waits (settings activate asynchronously) poll only until the apps are configured; the
judged views are read after that. Unexpected errors fail; an unreachable Engine or timeouts
block.

Tests: in-memory ports with one fault per documented behaviour plus catalog registration and
individual selection (`qa/runner/qa14482.test.mjs`), and the blocked prerequisite guards of
`local.sh` (`qa/runner/qa14482-prerequisites.test.ts`). Live proof:
`bun qa/runner/cli.ts run --target main --only <id>` for each id with the job's PostgreSQL
and S3.
