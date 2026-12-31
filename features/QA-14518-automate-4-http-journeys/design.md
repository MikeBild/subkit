# QA-14518 design

All work stays under `qa/`, plus this note and the German-text budgets the translation frees. All four journeys run
on one server-mode Engine, in one launcher suite built on `qa/lib/launcher.sh`:

| Suite | Harness | Journeys |
|---|---|---|
| `launcher-qa14518-http` | `qa/http-journeys/qa14518/` | all four |

## Components

- `local.sh`: the QA-14519 launcher shell (readiness with exit 77, Engine start, Engine-log check, teardown).
- `journey.mjs` (shell): setup, the ports, `attempt.json`.
- `client.mjs`: the dispatch client of journey 3. `dispatch(io, request)` and `collect(io, request)` do I/O only
  through `io`; `main` binds them to `fetch`, the receipts file and stdin/stdout.
- `cases.mjs`: `exercise(index, ports)` and the pure verdict `judge(index, seen)`.

The exploratory sources (`people-delivery-and-history`, `engine-http-upload-lifecycle`, `qa/business-data`) stay as
they are; their checks are the starting point. Personas, actions and criteria of journeys 2 and 3 take the approved
spec's English wording.

## Where the expectations come from

- `sandbox-data-tools.en.md`: decimal strings, `round` with `halfEven`.
- `http-api.en.md` ("Start a long run in the background", "Read the result"): `202` with `execution_id`; the same key
  starts no second run and answers the first ID with `idempotent_replay: true`; step output in `output_preview`.
- OpenAPI `BatchCreateResponseEntry`: `upload_url` is empty for dedup hits, `headers` carry the known content-length.

## Decisions

- One suite instead of one per given: all four need the same Engine, writer and invited readers.
- Not `qa/business-data/decisions.sh` for journey 2: it needs Docker and would only report `blocked` in factory jobs.
- The workflow approval goes through the owner's browser session, because an approval is a human act.
- The reconnect uses two real operating system processes; the API key travels on stdin and never reaches the
  receipts file.
- The replay's HTTP status is judged as 200 or 202, because the documentation does not name one.
- The mixed batch has the known file between two new ones, so swapped or regrouped entries are detected.

## Result on main

`bun qa/runner/cli.ts run --target main --only launcher-qa14518-http`: all four journeys `passed`.

## Tests

- `qa/runner/qa14518.test.mjs`: catalog registration and `--only` selection (AC-1 to AC-5), English text with the
  spec's criterion, `exercise` + `judge` against an in-memory Engine with one fault per checked behaviour, and
  `client.mjs` as two real processes.
- `qa/runner/qa14518-prerequisites.test.ts`: no PostgreSQL or object storage gives a blocked receipt and exit 77.
