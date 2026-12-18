# QA-14473 design

All changes stay under `qa/` (plus this design note), as the approved scope requires.
Follow the QA-14/QA-17 launcher pattern: one selectable suite `launcher-qa14473-mcp`
in `qa/journeys/catalog.json`, harness in `qa/mcp/qa14473/`.

- `local.sh`, `database-ready.mjs`, `storage-ready.mjs`: the QA-17 launcher shell with
  its PostgreSQL and object-storage readiness guards (exit 77 and a blocked receipt per
  selected journey); the signed release pin, isolation and teardown stay with
  `qa/lib/launcher.sh`; `qa/mcp/qa5/verify.py` checks the Engine request log.
- `journey.mjs`: bootstraps a server-mode Engine and creates separate people: the fixture
  writer (owner), an MCP member, an MCP app administrator, an independent HTTP member
  reader and an independent HTTP administrator. Keys are redacted from receipts.
- `cases.mjs`: `exercise(index, ports)` does I/O only through injected ports
  (`request` as reader/writer/admin, `mcp`, `tools`, `now`, `wait`) and records
  observations; `judge(index, actual)` is the pure verdict. Every request names its
  principal (there is no default person); `httpPrincipal[index]` is the independent HTTP
  person of each case (member reader for 1–3, administrator for 4), used for every
  readback and recorded as `principals.http` in the receipt.

Expectations come from the catalog criteria, the OpenAPI contract and the readbacks
of the exploratory harnesses (`mcp-connector-and-report-contracts`,
`mcp-integration-environment-and-counts`, `knowledge-search/surfaces-and-recovery`,
`mcp-app-readback-b`):

1. Disabled connector: HTTP `enabled=false` lists it, `enabled=false&health=not_ok`
   returns no items and total 0, MCP `list_connectors` still lists it.
2. Environment: HTTP `environment=prod` lists only the prod connector, `dev` only the
   dev peer, MCP `get_connector` reports `prod`.
3. Knowledge category: `list_knowledge_sources` is advertised with a `category`
   argument; its selection matches HTTP `GET /v1/knowledge-sources?category=` in IDs,
   categories and descriptions; the control category returns only its own source.
4. App budget day: a guarded assistant (`Asia/Kathmandu`, +05:45) — MCP `get_app` and
   HTTP `GET /v1/apps/{id}` report the same `budget_today` with bucket, tz, the local
   day and `resets_at` at the next local midnight; an unguarded neighbour app has no
   budget. The harness waits only until the products setting configures the app.

Unexpected errors fail; unreachable Engine or timeouts block. Tests: in-memory ports
with one fault per documented behaviour (`qa/runner/qa14473.test.mjs`), the shared
prerequisite guards (`qa14473-prerequisites.test.ts`) and individual selection
(`qa14473-selection.test.ts`, AC-5). Live proof: `bun qa/runner/cli.ts run --target main
--only <id>` for each id with the job's PostgreSQL and S3.
