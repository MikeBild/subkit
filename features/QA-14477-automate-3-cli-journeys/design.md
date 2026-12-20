# QA-14477 design

All changes stay under `qa/` (plus this design note), as the spec requires. One launcher suite
`launcher-qa14477-cli` in `qa/journeys/catalog.json`, harness in `qa/cli/qa14477/`, following the
QA-14479 launcher (`qa/http-audit/qa14479/`) and the CLI proxy of `qa/exploratory/cross-knowledge-cli-b/`.

- `local.sh`: the QA-14479 launcher shell (PostgreSQL and object-storage readiness probes, exit 77 with a
  blocked receipt per selected journey) plus `qa_launcher_prepare_cli`, which downloads the signed Linux
  CLI of the subject and checks its version and digest. Release pin, isolation and teardown stay with
  `qa/lib/launcher.sh`; `qa/mcp/qa5/verify.py` checks the Engine request log.
- `journey.mjs`: bootstraps a server-mode Engine. The owner acts through the signed CLI with a key of their
  own; the CLI talks to a loopback proxy that forwards to the Engine and claims every request, so the
  Engine-log check sees no unexplained call. A separately invited administrator is the independent HTTP
  reader. Setup (bootstrap, invitation, the workspace Egress rule API-key downloads need since #1436)
  ends before `started`; the log check covers the judged cases. One-time values never reach a receipt.
- `cases.mjs`: `exercise(index, ports)` does I/O only through injected ports (`cli`, `request`, `probe`,
  `download`, `file`, `digest`, `secret`); `judge(index, observation)` is the pure verdict.

Expectations come from the spec, the approved check and the CLI documentation (`--dedup`: "Reuse an
existing file with the same sha256; --no-dedup forces an upload"; `knowledge-sources restore`: "the
result is a new version"):

1. Force retransmission: a 6 MiB file (above the 5 MiB inline limit, so the sha256 dedup path applies) is
   uploaded, repeated as the deduplicated control, then forced with `--no-dedup`. The forced upload must
   send its bytes once and answer a new file record; the reader reads both records as ready with the
   delivered size and SHA-256, downloads the new one with the same SHA-256 and finds both in the inventory.
   The catalog criterion is sharpened to say this (the spec's Then repeated its When).
2. Least-privilege key: `apikeys create --name … --scopes workflow:read`. The reader's key inventory and
   `apikeys list` show the named key with only `workflow:read` and without its value. With the key, a
   separate HTTP caller reads the workflow list and detail (200) and is refused the rename (403); the
   workflow stays unchanged until the administrator's own rename persists (control).
3. Knowledge restore: `knowledge-sources import` of a bundle with `topic.md`, a reimport of the changed
   topic on the same slug (`updated`, same ID), `knowledge-sources restore --to 1` (version 3). The reader
   finds one source for the slug, history 3, 2, 1 with only 3 current, version 3's content hash equal to
   version 1's and different from version 2's, and the stored `topic.md` of versions 1 and 3 hashing (by
   the harness) to the original file. The German criterion, expected and readback text are now English.

## Live result on main

`bun qa/runner/cli.ts run --target main --only <id>` on the job's PostgreSQL and S3:

- `cli-issue-least-privilege-key-once` and `cli-knowledge-restore-bundle` pass, with no missing or
  unexpected Engine-log request.
- `cli-force-retransmission-of-known-content` fails and stays `known-failing`: the CLI sends the bytes to
  a new upload, but finalize finds a sibling with the same content hash, deletes the new upload and
  answers the earlier record (`apps/engine/src/files/service/intake.ts`, `finalizeFile`). The defect is in
  the catalog `reason`; the fix follows as a `found-by-qa` issue.

## Tests

- `qa/runner/qa14477.test.mjs`: catalog registration and individual `--only` selection (AC-1..AC-4),
  English journey text, pure verdicts and `exercise` against an in-memory Engine with one fault per
  criterion part (`--no-dedup` ignored, finalize folding into the earlier record, no byte transfer,
  corrupt download, write allowed, read refused, broader grants, key value shown again, reimport creating
  a second source, restore keeping the changed content, wrong current version).
- `qa/runner/qa14477-prerequisites.test.ts`: the real `local.sh` prerequisite path writes a blocked
  receipt and exits 77 without object storage or PostgreSQL (edge case).

## Parts

One part.
