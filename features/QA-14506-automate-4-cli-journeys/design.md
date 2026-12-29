# QA-14506 design

All work stays under `qa/` (plus this note). One launcher suite `launcher-qa14506-cli` in
`qa/journeys/catalog.json`, harness in `qa/cli/qa14506/`, following the QA-14501 and QA-14500 cli launchers
(`qa/cli/qa14501/`, `qa/cli/qa14500/`). The exploratory sources the catalog pointed at
(`qa/exploratory/execution-origin/journey.mjs`, `qa/exploratory/execution-calendar/journey.mjs`) stay as they
are; their checks are the starting point, run here against a server-mode Engine from the release pin with the
signed CLI and a separately invited reader.

- `local.sh`: the QA-14501 launcher shell (release pin, server-mode Engine, signed CLI, blocked receipts and
  exit 77 without PostgreSQL or object storage, Engine-log check).
- `journey.mjs`: bootstrap, owner key, the invited reader (HTTP and their own CLI key), the recording CLI proxy;
  ports `request`, `probe` (also POST with headers, never throws), `session`, `cli`, `now`, `wait`, `execution`.
- `cases.mjs`: `exercise(index, ports)` does I/O only through injected ports; `judge(index, seen)` is the pure
  verdict. Expectations per journey are listed in `qa/cli/qa14506/README.md`.

Expectations come from the criteria, `http-api.en.md` (start a run, background run with `Idempotency-Key`,
replay answers the first run's ID and `idempotent_replay: true`), the `workflows run --idempotency-key` help and
the OpenAPI description of `GET /v1/stats/executions` (`from`, `to`, `bucket`, `tz`, `group_by=request_source`,
`fill`, `workflow_id`).

Decisions:

- Each case has its own workflow and narrows every statistics request with `workflow_id`, so the cases of one
  Engine never count each other's runs.
- Journey 4 asks for Pacific/Honolulu before 10:00 UTC and for Pacific/Kiritimati from 10:00 UTC on, so the
  local date differs from UTC at any hour (assumption approved in the check).
- A daily bucket's date is the date its `ts` names (first ten characters); the report writes local midnight in
  the requested zone as a wall-clock timestamp with a `Z` suffix.

## Tests

- `qa/runner/qa14506.test.mjs`: catalog registration and `--only` selection (AC-1..AC-5), English journey text,
  the pure helpers, and `exercise` + `judge` against an in-memory Engine and CLI with one fault per part of each
  criterion.
- `qa/runner/qa14506-prerequisites.test.ts`: `local.sh` without PostgreSQL or object storage writes a blocked
  receipt and exits 77 (edge case).

## Parts

One part.
