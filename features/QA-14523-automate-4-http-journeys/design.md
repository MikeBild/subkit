# QA-14523 design

All work stays under `qa/`, plus this note. One launcher suite on `qa/lib/launcher.sh`:

| Suite | Harness | Engine | Journeys |
|---|---|---|---|
| `launcher-qa14523-http` | `qa/http-journeys/qa14523/` | server mode | all four |

## Components

- `local.sh`: the QA-14518 launcher shell (readiness with a blocked receipt and exit 77, release pin, Engine start,
  Engine-log check, teardown).
- `journey.mjs` (shell): setup, the ports, `attempt.json`.
- `cases.mjs`: `exercise(index, ports)` does I/O only through injected ports; `judge(index, seen)` is the pure verdict.

The exploratory sources (`engine-http-upload-lifecycle`, `http-setup-boundaries`, `intake-body-boundaries`) need a
local launcher of their own and also run sibling journeys; they stay as they are and are the starting point.

## Inputs and triggers

- Selection: `selectedCases` in `qa/runner/core/plan.ts` turns `--only <id>` into `selectedCases` of the reservation,
  which `local.sh` passes on as `QA_ONLY`.
- Criteria: the approved spec, equal to `criteria` in `qa/journeys/catalog.json`.

## Where the expectations come from

- OpenAPI of `POST /v1/files/{id}/finalize`: `409 conflict`. `GET /v1/files/{id}` names `version`, `sha256`, `status`.
- `reference-desktop-rules-schedules.en.md` ("Setup choices"): `first_job` has at most 120 characters, `services` up to
  50 connector slugs; fields left out keep their value.
- `http-api.en.md`: an invalid request answers `400 bad_request`.
- OpenAPI of the intake items: `original_snapshot` is the immutable capture.

## Decisions

- One suite: all four need the same Engine and the same invited people.
- An invited member (`member`) writes everything, because the personas are a workspace member and a curator, not the
  owner. A second invited member (`reader`) reads files and intake items back.
- Setup choices belong to one person, so their readback uses a second, separately issued key of the same member.
- An oversized replacement differs from the saved value in every character or slug. A truncated save would otherwise
  look like a preserved one.
- The reader downloads in a browser session: an API-key download waits for an Egress approval.

## Tests

- `qa/runner/qa14523.test.mjs`: registration and `--only` selection (AC-1 to AC-5), English text with the spec's
  criterion, `exercise` + `judge` against an in-memory Engine with one fault per checked behaviour.
- `qa/runner/qa14523-prerequisites.test.ts`: no PostgreSQL or object storage gives a blocked receipt and exit 77.
- Live proof: `bun qa/runner/cli.ts run --target main --only <id>`.

One part.

## Result on main

All four journeys `passed`; the Engine log shows exactly the requests the harness claims.
