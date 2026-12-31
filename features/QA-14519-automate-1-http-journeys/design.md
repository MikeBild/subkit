# QA-14519 design

All work stays under `qa/` (plus this note). The journey's given is a synthetic workspace with two independent
member identities, so it runs in its own launcher suite built on `qa/lib/launcher.sh` and the QA-14515
server-mode launcher shell:

| Suite | Harness | Engine | Journeys |
|---|---|---|---|
| `launcher-qa14519-http-files` | `qa/http-files/qa14519/` | server mode | `http-file-finalize-before-upload-recovers` |

The exploratory source (`qa/exploratory/engine-http-upload-lifecycle/journey.mjs`) stays as it is; its check is
the starting point.

The harness has the usual three parts:

- `local.sh`: release pin, readiness of PostgreSQL and object storage with a blocked receipt and exit 77 when
  missing, Engine start, Engine-log check (`qa/mcp/qa5/verify.py`), teardown.
- `journey.mjs`: setup before `started` (bootstrap, writer key, invited reader with a key of their own and a
  browser session), the ports `call` (JSON), `raw` (bytes to the upload slot) and `download` (the reader's
  session download), `attempt.json`.
- `cases.mjs`: `exercise(index, ports)` does I/O only through injected ports; `judge(index, seen)` is the pure
  verdict.

Expectations come from the criterion and the documentation (OpenAPI of the files routes):

- `POST /v1/files/batch-create` answers 201 with one grant per entry: an `upload_url` and the required `headers`
  for new bytes, an empty URL only for a dedup hit.
- `PUT /v1/files/{id}/upload` answers 200 ("Stored").
- `POST /v1/files/{id}/finalize` documents `404 not_found` for a missing object and answers 200 with the file.
- `GET /v1/files/{id}` shows the file `status` (`pending` before finalization, `ready` after) and its `sha256`;
  `GET /v1/files/{id}/content` returns the bytes.

Decisions:

- Every write is the owner's own key; every judged read is the invited member's.
- The bytes and filename carry a random token and the slot is allocated without a SHA-256, so no earlier upload
  can satisfy the slot by deduplication.
- "Without consuming the slot" is judged on two independent observations: the reader still sees the same file
  `pending` after the premature finalize, and the granted upload URL still accepts the bytes.
- "Recover" is judged end to end: the second finalize answers `ready`, the reader sees `ready` with the uploaded
  SHA-256, and the reader's download returns exactly the uploaded bytes.

## Result on main

`bun qa/runner/cli.ts run --target main --only http-file-finalize-before-upload-recovers`: `passed`. The
premature finalize answered `404 not_found`, the reader still saw the file `pending`, the upload answered 200,
the second finalize 200 `ready`, and the reader saw the uploaded SHA-256 and downloaded the exact bytes.

A first run downloaded with the reader's API key and got `409 approval_required`: the documented Egress rule
(OpenAPI of `GET /v1/files/{id}/content`, `guardFileEgress`) holds an API-key download for a person's approval.
That is the documented behaviour, not a defect, so the reader downloads in a browser session signed in through
the API-key login form, as in QA-14514.

## Tests

- `qa/runner/qa14519.test.mjs`: catalog registration and `--only` selection (AC-1, AC-2), English journey text,
  and `exercise` + `judge` against an in-memory Engine with one fault per part of the criterion.
- `qa/runner/qa14519-prerequisites.test.ts`: `local.sh` without PostgreSQL or object storage writes a blocked
  receipt and exits 77 (edge case).

## Parts

One part.
