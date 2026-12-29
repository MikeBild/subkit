# QA-14514 design

All work stays under `qa/` (plus this note). The four journeys share the given "Managed Cloud isolated signed
Engine and PostgreSQL, synthetic writer and independent reader", so they run in one launcher suite built on
`qa/lib/launcher.sh` and the QA-14509 server-mode launcher shell:

| Suite | Harness | Engine | Journeys |
|---|---|---|---|
| `launcher-qa14514-http-files` | `qa/http-files/qa14514/` | server mode | `files-clear-description-removes-search-match`, `files-content-history-retains-twenty-earlier-versions`, `files-empty-metadata-patch-preserves-record`, `files-human-description-filter-excludes-cleared` |

The exploratory sources (`qa/exploratory/file-metadata-clear`, `file-retention`, `file-metadata-validation`,
`file-catalog-fields`) stay as they are; their checks are the starting point.

The harness has the usual three parts:

- `local.sh`: release pin, readiness of PostgreSQL and object storage with a blocked receipt and exit 77 when
  missing, Engine start, Engine-log check (`qa/mcp/qa5/verify.py`), teardown.
- `journey.mjs`: setup before `started` (bootstrap, writer key, invited reader, reader browser session), the
  ports, `attempt.json`.
- `cases.mjs`: `exercise(index, ports)` does I/O only through injected ports; `judge(index, seen)` is the pure
  verdict.

Expectations come from the criteria and the documentation (OpenAPI of the files routes):

- `UpdateFile.description` is nullable; `UpdateFile` requires at least one of filename, description, category, so
  `{}` is a validation error (`400 bad_request`).
- `GET /v1/files?q=` searches the catalog; `description_source=human` is the human filter.
- `GET /v1/files/{id}/versions`: "The newest 20 earlier versions are kept", newest first, `current` marks the
  content the file serves now. `POST /v1/files/{id}/replace` keeps the id.

Decisions:

- Every fixture write is the owner's own key; every judged read is the invited member's.
- Search terms and file names carry a random token, so the reader's searches cannot match another case's file.
- Each replacement has distinct bytes: identical content is refused as `duplicate_content`, which would judge that
  guard instead of the retention.
- The download runs in the reader's browser session, as in QA-14509 (`guardFileEgress` holds API-key downloads).

## Result on main

`bun qa/runner/cli.ts run --target main --only launcher-qa14514-http-files`: all four journeys `passed`.

## Tests

- `qa/runner/qa14514.test.mjs`: catalog registration and `--only` selection (AC-1..AC-5), English journey text,
  and `exercise` + `judge` against an in-memory Engine with one fault per part of each criterion.
- `qa/runner/qa14514-prerequisites.test.ts`: `local.sh` without PostgreSQL or object storage writes a blocked
  receipt and exits 77 (edge case).

## Parts

One part.
