# QA-14483 audit journeys

Launcher suite `launcher-qa14483-http-audit` (`qa/journeys/catalog.json`):

- `auditor-scopes-mixed-resource-category-to-selected-types`
- `auditor-traces-api-origin-through-queue-execution`

```sh
bun qa/runner/cli.ts run --target main --only auditor-traces-api-origin-through-queue-execution
```

`local.sh` is the QA-14479 launcher shell: it starts a server-mode Engine from the release pin
through `qa/lib/launcher.sh`. Without Docker it needs `QA_EXTERNAL_DATABASE_URL` (the runner
derives it from a loopback `DATABASE_URL`) and `QA_EXTERNAL_OBJECT_STORAGE_*`; a missing or
unreachable service writes a blocked receipt per selected journey and exits 77.

`journey.mjs` creates two administrators: the bootstrap owner, who writes fixtures through a key of
their own, and a separately invited auditor who performs every judged readback. The execution
authority of the queue journey is granted from the owner's signed-in browser session (the product's
API-key login form, session cookie and CSRF token). Plaintext keys, the session cookie and the CSRF
token are redacted from the receipts. `cases.mjs` holds the steps (`exercise`, I/O through injected
ports) and the pure verdict (`judge`). `qa/mcp/qa5/verify.py` then checks every claimed HTTP call
and execution against the Engine log.
