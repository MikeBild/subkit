# QA-14496 design

All changes stay under `qa/` (plus this design note), as the approved scope requires.
One launcher suite `launcher-qa14496-mcp` in `qa/journeys/catalog.json`, harness in
`qa/mcp/qa14496/`, following the QA-14493 launcher pattern. The exploratory harness
`qa/exploratory/mcp-integration-audit/journey.mjs` stays as it is (reference only); its other
spec-only goals remain `spec-only`.

- `local.sh`: the QA-14493 launcher shell. It reuses the QA-14473 PostgreSQL and object-storage
  readiness probes (exit 77 and a blocked receipt per selected journey); the signed release pin,
  isolation and teardown stay with `qa/lib/launcher.sh`; `qa/mcp/qa5/verify.py` checks the Engine
  request log. Without Docker it runs against `QA_EXTERNAL_DATABASE_URL` and
  `QA_EXTERNAL_OBJECT_STORAGE_*`.
- `journey.mjs`: bootstraps a server-mode Engine. The owner only creates people; every role is a
  separate person with its own key (keys redacted from receipts):
  - `mcp`: the MCP caller (`admin` role, scopes `*` + `mcp:authoring`).
  - `reader`: the independent HTTP reader (`admin` role; `member` has no `audit:read`).
  - `editorA`, `editorB`: two editors who change subscriptions over HTTP (`admin` role).
  The HTTP port records the `x-trace-id` response header the Engine publishes for each request.
- `cases.mjs`: `exercise(index, ports)` does I/O only through injected ports (`request` as a
  named principal, returning `{body, trace}` when asked with `traced: true`; `call` for MCP tools;
  `pause`) and records observations; `judge(index, actual)` is the pure verdict.

Expectations come from the catalog criteria and the documented contracts: `list_audit` "Filter by
... resource, ... trace/correlation"; `GET /v1/audit-log` with `resource_type`, `resource_id`,
`trace_id`; every Engine HTTP response carries its trace in `x-trace-id`.

1. Edit by trace: `editorA` creates subscriptions X and Y; `editorB` edits X (the edit under
   test, its published `x-trace-id` is T) and then edits Y (a sibling edit with its own trace).
   The independent reader opens X's ledger over HTTP and finds the `subscription.updated` entry.
   Passed when T is present, the edit entry records `trace_id` T, `list_audit` with `trace_id` T
   returns exactly that one entry (same id, action, resource, actor, trace, ts) and the reader's
   `GET /v1/audit-log?trace_id=T` returns the same entries. The sibling edit and both creations
   must not appear.
2. Resource isolation: `editorA` creates subscriptions X and Y; `editorB` edits X and edits Y.
   `list_audit` with `resource_type=subscription` and `resource_id=X` must return exactly X's
   creation and edit (both carrying `resource_id` X) and none of Y's entries; the reader's HTTP
   query with the same filters returns the same entries. The reader's HTTP ledger for Y must
   record Y's creation and edit, so the exclusion is meaningful.

Unexpected errors fail; an unreachable Engine or timeouts block.

Tests: in-memory ports with one fault per documented behaviour plus catalog registration and
individual selection (`qa/runner/qa14496.test.mjs`), and the blocked prerequisite guards of
`local.sh` (`qa/runner/qa14496-prerequisites.test.ts`). Live proof:
`bun qa/runner/cli.ts run --target main --only <id>` for each id with the job's PostgreSQL and S3.

One part; no part plan needed.
