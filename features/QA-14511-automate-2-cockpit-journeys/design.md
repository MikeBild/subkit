# QA-14511 design

All changes stay under `qa/`, plus this design note and the lower German-text budgets that the
translation frees (`.factory/rules.md`). No product code changes.

## Components and edges

One launcher suite, `launcher-qa14511-cockpit`, in `qa/cockpit/qa14511/` runs both journeys on one
server-mode Engine. It follows the accepted QA-14510 cockpit suite:

- `local.sh` (shell): `qa/lib/launcher.sh` starts the signed Engine from `qa/coverage/release-pin.json`
  on the Compose PostgreSQL/MinIO or, without Docker, on `QA_EXTERNAL_DATABASE_URL` and
  `QA_EXTERNAL_OBJECT_STORAGE_*`, isolates its runtime and tears it down. The QA-14473 readiness
  probes and a Chromium check write one blocked verdict per selected journey and exit 77.
- `journey.mjs` (imperative shell): bootstraps one synthetic workspace, allows workspace Egress as
  fixture setup (the documented way to download a file's bytes with an API key without a question),
  invites one member per journey (an acting key and a separate read-back key), runs the selected
  journeys and writes `attempt.json`. Every HTTP call it makes is claimed there; Cockpit steps run in
  Chromium contexts signed in with an API key.
- `cases.mjs` (functional core): the criteria and one pure verdict per journey (`judgeRemoveOne`,
  `judgeRestage`), plus `chipFilenames`, `sha256` and `stagingWindowMs`.
- Engine-log check: `qa/cockpit/qa14475/verify.py`, unchanged.

The journeys' catalog `source` points at `qa/cockpit/qa14511/journey.mjs`. The German catalog text
(goal, persona, action, channel, criterion, readback) is translated into English with the wording of
the approved spec.

## Journeys, expectations and the independent read-back

Expected behaviour comes from the catalog criteria and
`apps/engine/src/http/reference/reference-files-results-signals.en.md`, "Files for your next chat
message": `POST` takes `{"$file": "<file id>"}` for a file that already exists; the answer is
`{id, file, staged_at, expires_at}`; a file waits for 24 hours; staging the same file again only renews
its time; only the owner removes a waiting file.

1. `chat-composer-remove-one-pending-entry-without-deleting-original`: the member stages `keep.txt`
   and `discard.txt` over HTTP, opens `/cockpit/chat`, sees both chips and clicks the remove button of
   the `discard.txt` chip. The Cockpit's own `DELETE` of that entry must succeed (2xx) and the chip
   disappear while `keep.txt` stays. Read back: the reader key lists exactly the `keep.txt` entry, both
   original files are still in the member's files and download with identical bytes, and a fresh
   Cockpit session offers only `keep.txt`.
2. `chat-composer-restage-renews-without-duplicate`: the member stages `reusable.txt`, claims it into
   a new conversation (composer empty), then stages the same file id with `{"$file": ...}` and, a
   moment later, once more. Both stages must be accepted with the same file id and the same pending id;
   the second `expires_at` must be later than the first and about 24 hours after the second stage.
   Read back: the reader key lists exactly one pending entry for that file with the renewed
   `expires_at`, the conversation still holds exactly the file, the bytes are identical, and a fresh
   Cockpit session offers exactly one `reusable.txt` chip.

A step that throws fails its journey with the step name; a setup failure blocks every selected
journey. A journey that exposes a product defect on `main` is registered `known-failing` with the
defect in `reason`; the others are `automated`.

## Tests

`qa/runner/qa14511.test.mjs`: catalog registration and `--only` selection per journey, English
catalog text that keeps the spec's criteria, one fault per checked behaviour for both verdicts, and the
blocked environment (no database: exit 77 and one blocked verdict per selected journey). Live proof:
`bun qa/runner/cli.ts run --target main --only <id>` on the job's PostgreSQL and S3.

One part; it fits one run.
