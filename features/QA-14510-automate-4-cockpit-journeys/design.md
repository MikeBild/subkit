# QA-14510 design

All changes stay under `qa/`, plus this design note and the lower German-text budgets that the
translation frees (`.factory/rules.md`). No product code changes.

## Components and edges

One launcher suite, `launcher-qa14510-cockpit`, in `qa/cockpit/qa14510/` runs all four journeys on
one server-mode Engine. It follows the accepted QA-14505 cockpit suite:

- `local.sh` (shell): `qa/lib/launcher.sh` starts the signed Engine from `qa/coverage/release-pin.json`
  on the Compose PostgreSQL/MinIO or, without Docker, on `QA_EXTERNAL_DATABASE_URL` and
  `QA_EXTERNAL_OBJECT_STORAGE_*`, isolates its runtime and tears it down. The QA-14473 readiness
  probes and a Chromium check write one blocked verdict per selected journey and exit 77.
- `journey.mjs` (imperative shell): bootstraps one synthetic workspace, allows workspace Egress as
  fixture setup (the documented way to download a file's bytes with an API key without a question,
  as in QA-14503), invites the members each journey needs (each with an acting key and a separate
  read-back key), runs the selected journeys and writes `attempt.json`. Every HTTP call it makes is
  claimed there; Cockpit steps run in Chromium contexts signed in with an API key.
- `cases.mjs` (functional core): the criteria and one pure verdict per journey (`judgeFocus`,
  `judgePrivateHandoff`, `judgeStaleSelection`, `judgeOversized`), plus `chipFilenames`,
  `composerLimitBytes` and `sha256`.
- Engine-log check: `qa/cockpit/qa14475/verify.py`, unchanged.

The journeys' catalog `source` points at `qa/cockpit/qa14510/journey.mjs`. The German catalog text
(goal, persona, action, channel, criterion, readback) is translated into English, keeping the meaning
of every criterion as the approved spec words it.

## Journeys, expectations and the independent read-back

Expected behaviour comes from the catalog criteria and
`apps/engine/src/http/reference/reference-files-results-signals.en.md`, "Files for your next chat
message": the Cockpit chat picks waiting files up when it opens or gets focus; files are limited to
5 MB (5 MiB = 5,242,880 bytes, the check's assumption); only the owner sees, takes or removes a
waiting file, someone else's id answers `404`; a claim with one id that is not waiting is refused
with `404` and nothing changes.

1. `chat-composer-discover-staged-file-on-focus`: the member opens `/cockpit/chat`, a second tab
   takes the focus (focus emulation off, so `document.hasFocus()` is real), a file is staged over
   HTTP, the chat tab is focused again. The composer must refetch the tray and show exactly the new
   chip; the member's reader key must list exactly that pending id and download the exact bytes.
2. `chat-composer-keeps-private-handoff-with-its-owner`: member A stages a file; member B signs in
   fresh, opens the chat (Cockpit's own tray read and chips) and reads the tray over HTTP: nothing
   pending. B's `DELETE` and `claim` of A's id must be refused (4xx; the reference names `404`) and
   B's conversation stays empty. A's reader still lists the entry, a fresh Cockpit session of A shows
   it, A claims it, the conversation holds exactly that file and the bytes are identical.
3. `chat-composer-reject-stale-selection-atomically`: two files staged, one removed; a claim of the
   live and the removed id must answer `404` with the tray and the conversation unchanged (reader key
   and a fresh Cockpit session on the conversation). The corrected claim of the live id alone must
   attach exactly that file and empty the tray (reader key and the reloaded Cockpit).
4. `chat-composer-rejects-oversized-attachment-without-creating-file`: one file waits; an upload of
   5 MiB + 1 byte must answer `413` with the tray and the member's file ids unchanged; an upload of
   exactly 5 MiB must be accepted and download byte for byte; a fresh Cockpit session must show the
   accepted and the earlier file, newest first.

A step that throws fails its journey with the step name; a setup failure blocks every selected
journey. A journey that exposes a product defect on `main` is registered `known-failing` with the
defect in `reason`; the others are `automated`.

## Tests

`qa/runner/qa14510.test.mjs`: catalog registration and `--only` selection per journey, English
catalog text that keeps the spec's criteria, one fault per checked behaviour for every verdict, and
the blocked environment (no database: exit 77 and one blocked verdict per selected journey). Live
proof: `bun qa/runner/cli.ts run --target main --only <id>` on the job's PostgreSQL and S3.

One part; it fits one run.
