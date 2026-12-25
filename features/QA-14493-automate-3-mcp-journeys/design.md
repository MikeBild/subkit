# QA-14493 design

All changes stay under `qa/` (plus this design note), as the approved scope requires.
One launcher suite `launcher-qa14493-mcp` in `qa/journeys/catalog.json`, harness in
`qa/mcp/qa14493/`, following the QA-14490 launcher pattern. The exploratory harnesses
(`qa/exploratory/mcp-resource-index`, `qa/exploratory/mcp-integration-audit`) stay as they are;
their other goals remain `spec-only`.

- `local.sh`: the QA-14490 launcher shell. It reuses the QA-14473 PostgreSQL and object-storage
  readiness probes (exit 77 and a blocked receipt per selected journey); the signed release pin,
  isolation and teardown stay with `qa/lib/launcher.sh`; `qa/mcp/qa5/verify.py` checks the Engine
  request log. Without Docker it runs against `QA_EXTERNAL_DATABASE_URL` and
  `QA_EXTERNAL_OBJECT_STORAGE_*`, so the factory job produces real verdicts.
- `journey.mjs`: bootstraps a server-mode Engine. The owner only creates people; every other
  role is a separate person with its own key (keys redacted from receipts):
  - `mcp`: the MCP caller (`admin` role, scopes `*` + `mcp:authoring`).
  - `reader`: the independent HTTP reader (`admin` role).
  - `editorA`, `editorB`: two editors who change subscriptions over HTTP (`admin` role).
  The built-in `member` role has neither `stats:read` (operator digest) nor `audit:read`, so a
  plain member is never offered the digest resource or the audit ledger; the two "member
  identities" of journey 1 are therefore two workspace people with the `admin` role.
- `cases.mjs`: `exercise(index, ports)` does I/O only through injected ports (`request` as a
  named principal, `resources` for the picker, `read` for `resources/read`, `call` for MCP tools,
  `pause` between fixture writes) and records observations; `judge(index, actual)` is the pure
  verdict.

Expectations come from the catalog criteria and the documented contracts (MCP resource
`subkit://operator/health-digest` "Operator health digest", `application/json`, gated by
`stats:read`; `GET /v1/operator/health-digest`; `list_audit` "Filter by actor ... UTC time bounds.
`ts_to` is exclusive."; `GET /v1/audit-log`):

1. Operator digest: as fixture, `editorA` saves a workflow whose step throws and runs it, so the
   digest has a failed run to summarize. The MCP caller finds the digest resource in its picker,
   reads it, and the independent reader fetches `GET /v1/operator/health-digest`. Passed when the
   resource is advertised with title `Operator health digest` and media `application/json`, its
   text is JSON, and the health summary (`window_hours`, `headline`, `all_clear`,
   `failure_groups`, `patch_candidates`, `risk`) is equal on both channels with
   `window_hours > 0`. `generated_at`, `rendered` and the principal-specific `attention` block are
   not compared.
2. Audit by actor: `editorA` creates subscription X, `editorB` creates Y, `editorB` edits X,
   `editorA` deletes Y. Each actor's changes therefore span both subscription IDs. `list_audit`
   with `resource_type=subscription` and `actor_id` of each editor must return exactly that
   editor's two changes (`created X`, `deleted Y` for A; `created Y`, `updated X` for B), every
   entry carrying that actor, and the independent reader's `GET /v1/audit-log` with the same
   filters returns the same entries.
3. Exclusive upper bound: `editorA` creates subscription Z, waits, edits it. The independent
   reader looks up the edit's published `ts` (UTC, `Z`). `list_audit` with `resource_id=Z` and
   `ts_to` = that timestamp must return the creation but not the edit; with the bound advanced by
   one millisecond it must return both. The independent reader's HTTP query with each bound
   returns the same entries as MCP.

Unexpected errors fail; an unreachable Engine or timeouts block.

Tests: in-memory ports with one fault per documented behaviour plus catalog registration and
individual selection (`qa/runner/qa14493.test.mjs`), and the blocked prerequisite guards of
`local.sh` (`qa/runner/qa14493-prerequisites.test.ts`). Live proof:
`bun qa/runner/cli.ts run --target main --only <id>` for each id with the job's PostgreSQL and S3.

One part; no part plan needed.
