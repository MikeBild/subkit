# QA-14479 design

All changes stay under `qa/` (plus this design note and the German-text budget the repository
rules require when a German journey is translated). One launcher suite
`launcher-qa14479-http-audit` in `qa/journeys/catalog.json`, harness in `qa/http-audit/qa14479/`,
following the QA-14474 http-audit launcher.

- `local.sh`: the QA-14474 launcher shell with its PostgreSQL and object-storage readiness
  probes (exit 77 and a blocked receipt per selected journey); the signed release pin,
  isolation and teardown stay with `qa/lib/launcher.sh`; `qa/mcp/qa5/verify.py` checks the
  Engine request log.
- `journey.mjs`: bootstraps a server-mode Engine; the owner acts through a person key of their
  own (the bootstrap credential cannot own tasks), the auditor is a separately invited
  administrator. Every `plaintext_*` value the Engine returns is redacted from receipts.
- `cases.mjs`: `exercise(index, ports)` does I/O only through injected ports (`request` as
  `owner`, `auditor` or with a key issued inside the case, `probe` for expected refusals,
  `wait`); `judge(index, observation)` is the pure verdict. Every judged audit and execution
  readback runs as the auditor.

Expectations come from the catalog criteria, the OpenAPI audit contract (`api_key_id` filter,
`ts_to` "Exclusive UTC upper bound", `AuditEntry.api_key_id` as the verified key next to
`recorded_api_key_id`) and the onboarding guide (`DELETE /v1/identity/users/{id}` only
deactivates):

1. Key rotation: an active person creates a task with the original key, rotates it, the owner
   revokes the original (its key then answers 401), the person creates a second task with the
   replacement. `api_key_id=<original>` returns only the first task's `task.created` entry,
   `api_key_id=<replacement>` only the second; both entry details name the verified key, the
   same actor and `access_type: api_key`.
2. UTC cutoff: two tasks are created 50 ms apart; the boundary instant is the `ts` of the later
   entry's detail. `ts_to=<cutoff>` returns only the earlier entry, `ts_from=<cutoff>` the
   boundary entry exactly once, `ts_to=<cutoff + 1 ms>` both.
3. Deactivation: an active member runs a draft workflow with their own key; the auditor reads
   the succeeded run and its caller; the owner deactivates the member; the member's key then
   answers 401 and the auditor's reopened run is unchanged (id, status, caller principal and
   kind).

Unexpected HTTP errors fail the case; an Engine that cannot be bootstrapped blocks it.

Tests: pure verdicts with one fault per criterion part, `exercise` against an in-memory Engine
with injected faults (ignored key filter, missing verified key, inclusive `ts_to`, caller lost
on deactivation), catalog registration and individual `--only` selection
(`qa/runner/qa14479.test.mjs`), and the blocked prerequisite guards of `local.sh`
(`qa/runner/qa14479-prerequisites.test.ts`). Live proof:
`bun qa/runner/cli.ts run --target main --only <id>` for each id with the job's PostgreSQL and S3.
