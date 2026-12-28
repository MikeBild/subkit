# QA-14503 chat composer and compaction journeys

Launcher suite `launcher-qa14503-chat-composer` (`qa/journeys/catalog.json`):

- `chat-composer-member-can-stage-while-system-principal-cannot`
- `chat-composer-recovers-pending-file-after-engine-restart`
- `chat-composer-reopen-files-in-newest-first-order`
- `chat-member-reopen-explicit-compaction-summary`

```sh
bun qa/runner/cli.ts run --target main --only chat-composer-member-can-stage-while-system-principal-cannot
bun qa/runner/cli.ts run --target main --only chat-composer-recovers-pending-file-after-engine-restart
bun qa/runner/cli.ts run --target main --only chat-composer-reopen-files-in-newest-first-order
bun qa/runner/cli.ts run --target main --only chat-member-reopen-explicit-compaction-summary
```

`local.sh` is the QA-14494 launcher shell. It starts a server-mode Engine from the release pin through
`qa/lib/launcher.sh`. Without Docker it needs `QA_EXTERNAL_DATABASE_URL` (the runner derives it from a
loopback `DATABASE_URL`) and `QA_EXTERNAL_OBJECT_STORAGE_*`. A missing or unreachable service writes a
blocked receipt for each selected journey and exits 77.

`journey.mjs` runs in two phases around a real Engine restart:

1. `QA_PHASE=prepare` bootstraps the workspace. The owner allows workspace Egress, the documented way to
   download a file's bytes with an API key without a question (`when-subkit-asks.en.md`). It issues a
   system account key scoped to `conversation:read` and `conversation:write` and invites one member per
   journey, each with a `writer` and an independent `reader` key. It then runs every selected journey,
   and journey 2 up to the restart.
2. Between the phases `local.sh` restarts the signed Engine with
   `qa/exploratory/cockpit-source-view-b/restart.sh`. The restart keeps the executable, environment,
   port, database and object storage, and runs a new process. `restart.json` records both PIDs and is
   kept only when the new process answers `/ready`.
3. `QA_PHASE=resume` finishes journey 2 after the restart and writes `attempt.json`.
   `qa/mcp/qa5/verify.py` then checks every claimed HTTP call against the Engine log of both processes.

`cases.mjs` holds the steps (`exercise`, I/O only through the injected ports `call` and `restart`) and the
pure verdict (`judge`) against the catalog criteria and the documented composer routes
(`apps/engine/src/http/reference/reference-files-results-signals.en.md`). Every judged read runs as the
member's `reader`. The workspace file inventory is also read as the `owner`. Plaintext keys are redacted
from the receipts.

The older Docker harnesses `qa/files-results/workflow-data.py` and `qa/chat-package23/r2.mjs`, `r3.mjs` and
`r4.mjs` cover the same behaviour on a Compose release and stay as they are.
