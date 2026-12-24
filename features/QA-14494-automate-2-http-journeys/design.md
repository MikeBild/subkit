# QA-14494 design

All changes stay under `qa/` (plus this design note and the German-text budget the translation
lowers), as the approved scope requires. One launcher suite `launcher-qa14494-chat-composer` in
`qa/journeys/catalog.json`, harness in `qa/chat-composer/qa14494/`, following the accepted QA-14491
launcher suite (`qa/http-catalog/qa14491/`). The older Docker-only harnesses
(`qa/chat-package23/r2.mjs`, `qa/chat-composer-concurrent/`) stay untouched; they need Docker and
cannot run in Docker-less jobs.

- `local.sh`: the QA-14491 launcher shell. It reuses the QA-14473 PostgreSQL and object-storage
  readiness probes (exit 77 and a blocked receipt per selected journey); the signed release pin,
  isolation and teardown stay with `qa/lib/launcher.sh`; `qa/mcp/qa5/verify.py` checks every claimed
  HTTP call against the Engine request log.
- `journey.mjs`: bootstraps a server-mode Engine, invites one member and issues three separate keys
  for that member: `writer` (stages files, creates chats, claims), `rival` (the second, concurrent
  claimer) and `reader` (the independent HTTP readback). The composer tray belongs to a person, so all
  three are the same member; the readback still uses its own credential. Plaintext keys are redacted.
- `cases.mjs`: `exercise(index, ports)` does I/O only through the injected port `call` (a request as a
  named principal that answers `{status, body}`, `binary: true` answers the raw bytes) and records
  observations; `judge(index, actual)` is the pure verdict. Every judged read runs as `reader`.

Expected behaviour comes from the catalog criteria and the documented claim API
(`apps/engine/src/http/reference/reference-files-results-signals.en.md`, "Files for your next chat
message"): `claim` takes `{conversation_id, ids?}`; without `ids` it takes every waiting file; a claim
naming an id that is no longer waiting is refused with `404` and changes nothing.

1. `chat-composer-claim-entire-tray-without-selection`: the writer creates a destination and a sibling
   chat (both empty for the reader) and stages three text files with non-ASCII names; the reader sees
   exactly those three waiting. The writer claims into the destination without `ids`. Expected: the
   claim answers 200; the reader's tray is empty; the destination lists exactly the three files with
   their names; the sibling lists none; each listed file digest equals the staged bytes (a key-based
   download of the content waits for the workspace Egress rule, which asks by default).
2. `chat-composer-concurrent-claim-keeps-single-destination`: a sequential control (claim, then a
   second claim of the same id into another chat) and five concurrent trials. In each trial the writer
   and the rival create one chat each, the writer stages one file, and both claim that file at the same
   time into their own chat. Expected in every trial: exactly one claim answers 200 and the other 404;
   the winner's chat lists exactly that file, the loser's chat lists none; the tray is empty; the
   listed digest equals the staged bytes.

Unexpected errors fail; an unreachable Engine or a timeout blocks.

Tests: in-memory ports with one fault per documented behaviour, catalog registration and individual
selection (`qa/runner/qa14494.test.mjs`), and the blocked prerequisite guards of `local.sh`
(`qa/runner/qa14494-prerequisites.test.ts`). Live proof: `bun qa/runner/cli.ts run --target main
--only <id>` with the job's PostgreSQL and S3.

One part; it fits one run.
