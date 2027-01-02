# QA-14524 design

All work stays under `qa/` (plus this note, the feature index and the German-text allowlist). Both journeys collect
into the inbox over HTTP and are read back by a second member, so they share one launcher suite built on
`qa/lib/launcher.sh` and the QA-14519 launcher shell:

| Suite | Harness | Engine | Journeys |
|---|---|---|---|
| `launcher-qa14524-http-intake` | `qa/http-intake/qa14524/` | server mode | both |

The two source harnesses (`qa/files-results/journey.py`, `qa/knowledge-intake/journey.mjs`) belong to suites that need
Docker and a signed release. They stay as they are; their checks are the starting point.

- `local.sh`: readiness of PostgreSQL and object storage (blocked receipt and exit 77 when missing), release pin,
  Engine start, Engine-log check (`qa/mcp/qa5/verify.py`), teardown.
- `journey.mjs`: setup before `started` (bootstrap, an invited collector and an invited reader, each with a key of
  their own, the reader also with a browser session), the ports `call` and `download`, `attempt.json`.
- `cases.mjs`: `exercise(index, ports)` does I/O only through the ports; `judge(index, seen)` is the pure verdict.

Expectations come from the criteria and the documentation:

- `reference-files-results-signals.en.md`, "Files in the inbox": JSON must parse, otherwise `422 content_type_mismatch`;
  the item text is the file's whole text; `attachment.file_id` downloads through `GET /v1/files/{file_id}/content`.
- `collect-ideas-and-turn-them-into-knowledge-or-skills.en.md`: "SubKit replaces credentials such as API keys and
  tokens before an item is saved."

Decisions:

- Every write is the collector's; every judged read is the reader's.
- "Neither an item nor a file" compares the reader's complete inventories (`GET /v1/intake/items`, `GET /v1/files`, all
  pages, no status filter) before and after the refusal. "Exactly one item" compares them again after the correction.
- The file carries a random token, so no earlier upload can satisfy it by deduplication.
- The reader downloads in a browser session: the documented Egress rule holds an API-key download for an approval.
- The credential marker is made at run time. The observation never holds it: a found marker is masked and reported as
  leaked. Both halves are searched too, so a partly removed credential still fails.
- The redaction count is recorded but not judged, because neither the criterion nor the documentation promises it.

## Tests

- `qa/runner/qa14524.test.mjs`: catalog registration and `--only` selection (AC-1, AC-2, AC-3), English journey text,
  and `exercise` + `judge` against an in-memory inbox with one fault per part of each criterion.
- `qa/runner/qa14524-prerequisites.test.ts`: `local.sh` without PostgreSQL or object storage writes a blocked receipt
  and exits 77 (edge case).

## Parts

One part.
