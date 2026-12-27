# QA-14499 design

All product-facing changes stay under `qa/` (plus this note and the German-text budget in
`apps/engine/scripts/audit/allowlists/german-text.txt`, an audit allowlist that `.factory/rules.md`
asks to lower when a German journey is translated). One launcher suite `launcher-qa14499-mcp` in
`qa/journeys/catalog.json`, harness in `qa/mcp/qa14499/`, following the QA-14496 launcher pattern.

- `local.sh`: the QA-14496 launcher shell. It reuses the QA-14473 PostgreSQL and object-storage
  readiness probes (exit 77 and a blocked receipt per selected journey); the signed release pin,
  isolation and teardown stay with `qa/lib/launcher.sh`; `qa/mcp/qa5/verify.py` checks the Engine
  request log and that the log names exactly the executions the journey claims.
- `journey.mjs`: bootstraps a server-mode Engine. People (keys redacted from receipts):
  - `owner`: the bootstrap owner; writes fixtures and grants the workflow's execution authority in
    a signed-in browser session (an approval is a human act). Sets `server.public_base_url` so
    approval links can be minted.
  - MCP operator: a separate `admin` person with two user-owned keys. The admin-mode key carries
    `*`, `mcp:authoring` and `mcp:admin`, the documented admin mode (`mcp-clients.en.md`, access
    levels). The product-mode key carries no MCP scope; its `tools/list` is the default discovery
    the Given compares against.
  - `reader`: the independent HTTP reader (`admin` person).
- `cases.mjs`: `exercise(index, ports)` does I/O only through injected ports (`request`, `read`,
  `session`, `call`, `discovery`, `claim`, `pause`); `judge(index, actual)` is the pure verdict.

The admin-mode override is the credential scope, not the `SUBKIT_MCP_MODE` environment variable:
the launcher starts the Engine with a cleaned environment, and an Engine-wide override would leave
no product-mode discovery to compare against in the same Engine.

Given (both journeys): the admin-mode session lists every tool the case calls; product-mode
discovery lists fewer tools than admin mode and none of the case's admin-only tools
(`update_knowledge_source` for journey 2; journey 1 uses Read-level tools that both modes list).

1. Invoke and verify: the owner saves a transform-only workflow and grants a `dev` execution
   authority. The reader confirms it is published (current version, approved authority). Before
   the call the journey snapshots the workflow's executions over MCP (`list_executions`) and HTTP
   (`GET /v1/executions?workflow_id=`). The operator calls `run_workflow` once. The journey polls
   both lists until the new execution is terminal. Passed when exactly one new execution appears
   on both channels, `run_workflow` names that ID when it names one, and `get_execution` and
   `GET /v1/executions/{id}` both report the same execution ID, the selected workflow ID and
   `succeeded`.
2. Pending rename: the owner creates an inline knowledge source; the reader reads its name. The
   operator calls `update_knowledge_source` with a new name. Passed when the answer is the
   `needs_confirm` envelope for that tool with a `tool_call_id` and an approval link, and the
   reader's `GET /v1/knowledge-sources/{id}` then answers 200 with the same ID and the previous
   name. The rename is never approved or confirmed.

Setup order: runtime settings apply on the Engine's config tick (about one second after the PUT),
and approval links are built from `server.public_base_url`. After setting it, the journey polls
`/.well-known/oauth-protected-resource` (up to 20 s) until it names `<QA_BASE>/mcp`, and only then
opens any MCP session (`awaitPublicOrigin` in `cases.mjs`). Without that wait, envelopes came back
without an approval link depending on timing (acceptance round 1).

Observed on main@ec3e98f2f (local release `v14.19.0-main.e05220dea627`) after the wait: journey 2
passes. Journey 1 fails: `run_workflow` answers `needs_confirm` (guard `write_gate`, scope
`builtin`, with an approval link and a `tool_call_id`) and creates no execution, although the
transform writes nothing and its version is published with an approved authority. The journey is
`known-failing` with that defect in `reason`.

Tests: `qa/runner/qa14499.test.mjs` (catalog registration, an in-memory Engine with one fault per
documented behaviour, independence of the reader, blocked on an unreachable Engine, the public
origin wait and its place before the first MCP call) and
`qa/runner/qa14499-prerequisites.test.ts` (exit 77 and blocked receipts without database or storage).
