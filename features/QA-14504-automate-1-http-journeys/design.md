# QA-14504 design

All changes stay under `qa/`, plus this design note and the lower German-text budgets that the
translation allows. This follows the approved scope. There is one launcher suite,
`launcher-qa14504-chat-attachments`, in `qa/journeys/catalog.json`. Its harness lives in
`qa/chat-attachments/qa14504/` and follows the accepted QA-14494 suite (`qa/chat-composer/qa14494/`).
The older Docker-only harness `qa/chat-package23/r4.mjs` needs Docker and stays untouched.

- `local.sh`: the QA-14494 launcher shell, with the same QA-14473 PostgreSQL and object-storage
  readiness probes (exit 77 and a blocked receipt per selected journey). The signed release pin,
  isolation and teardown stay with `qa/lib/launcher.sh`.
- `journey.mjs`: bootstraps a server-mode Engine. The owner allows workspace Egress through the shared
  `qa/lib/workspace-egress.mjs`; `when-subkit-asks.en.md` documents this as the way to download a
  file's bytes with an API key without a question. It invites one member with two keys, `writer`
  (creates the chat, uploads, unlinks) and `reader` (the independent readback). It runs the selected
  journey and writes `attempt.json`; `qa/mcp/qa5/verify.py` checks every claimed HTTP call against the
  Engine log.
- `cases.mjs`: `exercise(index, ports)` does I/O only through the injected port `call` (a request as
  a named principal) and records observations. `judge(index, actual)` is the pure verdict.

Expected behaviour comes from the catalog criterion and the documented conversation attachment routes
(OpenAPI of `/v1/conversations/{id}/attachments`; `rest-api.md`): `POST` links a new file and answers
201 with its `slug`; `GET` lists the chat's links; `DELETE …/attachments/{slug}` answers 204, and 404
`not_found` when the slug is not linked; `GET /v1/files/{id}/content` returns the stored bytes.

1. `chat-member-unlinks-only-selected-same-name-attachment`: the writer creates a chat and a second,
   untouched control chat, then uploads two files with the same name `dispatch.txt` and different bytes.
   The reader lists both links with distinct slugs and the same filename. The writer unlinks the first
   upload by its slug, then repeats the same unlink. Expected: the unlink answers 204; the reader's list
   then holds exactly the sibling with its unchanged id, slug and filename; the repeat answers 404
   `not_found` and still leaves the sibling linked; the control chat stays empty; the reader downloads
   both stored files and their bytes equal the uploaded ones.

Unexpected errors fail; an unreachable Engine or a timeout blocks.

Tests: an in-memory port with one fault per documented behaviour, catalog registration, English
catalog text and individual selection (`qa/runner/qa14504.test.mjs`); the blocked prerequisite guards
of `local.sh` (`qa/runner/qa14504-prerequisites.test.ts`). Live proof:
`bun qa/runner/cli.ts run --target main --only chat-member-unlinks-only-selected-same-name-attachment`
with the job's PostgreSQL and S3.

One part; it fits one run.
