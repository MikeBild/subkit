# QA-14515 design

All work stays under `qa/` (plus this note). Both journeys share the given "Managed Cloud isolated signed Engine
and PostgreSQL, synthetic writer and independent reader", so they run in one launcher suite built on
`qa/lib/launcher.sh` and the QA-14509/QA-14514 server-mode launcher shell:

| Suite | Harness | Engine | Journeys |
|---|---|---|---|
| `launcher-qa14515-http-files` | `qa/http-files/qa14515/` | server mode | `files-search-by-category-only`, `files-stats-exclude-deleted-file` |

The exploratory sources (`qa/exploratory/file-catalog-fields`, `file-retention`) stay as they are; their checks are
the starting point.

The harness has the usual three parts:

- `local.sh`: release pin, readiness of PostgreSQL and object storage with a blocked receipt and exit 77 when
  missing, Engine start, Engine-log check (`qa/mcp/qa5/verify.py`), teardown.
- `journey.mjs`: setup before `started` (bootstrap, writer key, invited reader with a key of their own), the
  `call` port, `attempt.json`. No browser session: neither journey downloads a file.
- `cases.mjs`: `exercise(index, ports)` does I/O only through injected ports; `judge(index, seen)` is the pure
  verdict.

Expectations come from the criteria and the documentation (OpenAPI of the files routes):

- `UpdateFile.category` is a catalog category: lowercase words joined by single dashes, at most 40 characters.
- `GET /v1/files?q=` is the catalog search; the criterion itself sets that a term present only in a file's
  category selects that file and nothing else.
- `GET /v1/files/stats` (`FileStats`): `total`, `by_status`, `by_size_bucket` of the tenant's live files.
- `DELETE /v1/files/{id}` answers 204.

Decisions:

- Every fixture write is the owner's own key; every judged read is the invited member's.
- The category term carries a random token and appears in neither filename nor content, so only the category can
  match it; the sibling is the control that must stay unselected.
- The statistics are judged relative to the reader's own readings before the delete (the total and the deleted
  file's status count fall by one), and reconciled with the reader's list at both instants, so the files of the
  other case in the same Engine cannot disturb the verdict.

## Result on main

`bun qa/runner/cli.ts run --target main --only launcher-qa14515-http-files`: both journeys `passed`; each also
passes alone with `--only <id>`.

## Tests

- `qa/runner/qa14515.test.mjs`: catalog registration and `--only` selection (AC-1..AC-3), English journey text,
  and `exercise` + `judge` against an in-memory Engine with one fault per part of each criterion.
- `qa/runner/qa14515-prerequisites.test.ts`: `local.sh` without PostgreSQL or object storage writes a blocked
  receipt and exits 77 (edge case).

## Parts

One part.
