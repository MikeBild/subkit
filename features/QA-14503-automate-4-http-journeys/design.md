# QA-14503 design

All changes stay under `qa/`, plus this design note and the lower German-text budgets that the
translation allows. This follows the approved scope. There is one launcher suite,
`launcher-qa14503-chat-composer`, in `qa/journeys/catalog.json`. Its harness lives in
`qa/chat-composer/qa14503/` and follows the accepted QA-14494 suite (`qa/chat-composer/qa14494/`). The
older Docker-only harnesses (`qa/files-results/workflow-data.py`, `qa/chat-package23/r2.mjs`, `r3.mjs`,
`r4.mjs`) need Docker and stay untouched.

- `local.sh`: the QA-14494 launcher shell, with the same QA-14473 PostgreSQL and object-storage
  readiness probes (exit 77 and a blocked receipt per selected journey). The signed release pin,
  isolation and teardown stay with `qa/lib/launcher.sh`. Between the two `journey.mjs` phases it
  restarts the signed Engine with the tested helper `qa/exploratory/cockpit-source-view-b/restart.sh`
  (`qa/runner/source-restart.test.mjs`). The helper stops the process and starts the same executable
  with the same environment, working directory, port, database and object storage. Its receipt
  `restart.json` (both PIDs) counts only when the new process is alive and answers `/ready`.
- `journey.mjs`: `prepare` bootstraps a server-mode Engine. The owner allows workspace Egress through
  the shared `qa/lib/workspace-egress.mjs`. `when-subkit-asks.en.md` documents this as the way to
  download bytes with an API key without a question; without it the download answers
  `409 approval_required`. The script issues a system account key scoped to `conversation:read` and
  `conversation:write`, and invites one member per journey with two keys, `writer` and `reader` (the
  independent readback). The composer tray belongs to a person, so the reader is the same member with
  its own credential. The script runs the selected journeys, and journey 2 up to the restart, then saves
  its state in the runtime folder. `resume` finishes journey 2 and writes `attempt.json`, and
  `qa/mcp/qa5/verify.py` checks every claimed HTTP call against the Engine log.
- `cases.mjs`: `exercise(index, ports)` does I/O only through the injected ports `call` (a request as
  a named principal) and `restart`, and records observations. `judge(index, actual)` is the pure
  verdict. `beforeRestart` and `afterRestart` are the two halves of journey 2.

Expected behaviour comes from the catalog criteria and the documented composer routes
(`apps/engine/src/http/reference/reference-files-results-signals.en.md`). Only a person stages, and a
system account gets `403 person_required`. The tray lists newest first, and a file waits for 24 hours.
`claim` takes `{conversation_id, ids?}`. Compaction comes from the conversation API (`POST
/v1/conversations/{id}/compact` with `keep_last`, answering `summary` and `messages_collapsed`).

1. `chat-composer-member-can-stage-while-system-principal-cannot`: the system key and then the member's
   writer key stage the same body. Expected: 403 `person_required`; the reader's and the owner's file
   inventories and the reader's tray stay unchanged after the refusal. The member gets 201; the tray
   holds exactly that entry; both inventories gain exactly its file; the downloaded bytes equal the
   original.
2. `chat-composer-recovers-pending-file-after-engine-restart`: the writer creates a chat and stages a
   file. The reader reads the entry (id, file id, expiry), and the expiry is still ahead. Then comes a
   real restart (new PID). Expected: the same entry after the restart; the claim of that id answers
   200; the chat lists exactly that file; the tray is empty; the downloaded bytes equal the staged ones.
3. `chat-composer-reopen-files-in-newest-first-order`: the tray starts empty. The writer stages three
   files about 60 ms apart (their `staged_at` must differ), then the reader reads the tray. A fourth
   file follows. Expected: exactly the three ids newest first; then the fourth first and the earlier
   three unchanged.
4. `chat-member-reopen-explicit-compaction-summary`: two exchanges, then a compaction with
   `keep_last: 1`. Expected: 200 with `messages_collapsed > 0` and a summary. The reader's separate
   read shows the exact summary and the latest user message followed by an assistant answer. A
   follow-up turn answers 200 and appears with its answer, and the summary stays.

Unexpected errors fail, and an unreachable Engine or a timeout blocks. A restart without a valid
receipt fails journey 2.

Tests: in-memory ports with one fault per documented behaviour, catalog registration, English catalog
text and individual selection (`qa/runner/qa14503.test.mjs`); both `journey.mjs` phases against an
unreachable Engine and a missing restart receipt (`qa/runner/qa14503-phases.test.mjs`); the blocked
prerequisite guards of `local.sh` (`qa/runner/qa14503-prerequisites.test.ts`). Live proof:
`bun qa/runner/cli.ts run --target main --only <id>` with the job's PostgreSQL and S3.

One part; it fits one run.
