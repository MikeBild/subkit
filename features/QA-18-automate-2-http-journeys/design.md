# QA-18 design

Automation changes stay under `qa/` (plus the German-text allowlist budget the
repository rules require after a translation). No product code changes.

## Components and edges

- **Journey 1 `api-caller-reuses-budgeted-unit-after-cancellation-request`**:
  extend the QA-15 wrapper `qa/http-recovery/local.sh` with the driver
  `operator-caller-unit-after-cancel`. Its launcher `run.sh` gets the same runner
  isolation as its siblings (`QA_PROJECT`, `SUBKIT_HOST_PORT`, `SUBKIT_DB_PORT`,
  `QA_FIXTURE_PORT`, explicit `SUBKIT_ALLOW_MOCK=1`) and hands the existing
  `journey.mjs` to `qa/http-recovery/driver.mjs`, which converts its observation
  into one verdict through `receipt.mjs`. Suite `http-operator-caller-unit-after-cancel`.
- **Journey 2 `appointment-rebook-dst-gap`**: new wrapper
  `qa/business-data/decisions.sh <case> <evidence>` around
  `qa/business-data/run.sh decisions`. It checks Docker, Chromium and Playwright
  before provisioning (blocked receipt + `teardown.json`, exit 77), resolves the
  pin when the runner did not pass `QA_RELEASE`, selects the case through
  `QA_BUSINESS_ONLY`, runs in a fresh child directory and copies the receipts up.
  `run.sh` honours the runner's `QA_PROJECT` and ports. Suite
  `business-data-appointment-dst-gap`.

## Inputs and triggers

- `qa/runner/adapters/suite.ts:executeSuite` supplies `QA_PROJECT`, ports,
  `QA_RELEASE` and the evidence directory; receipt suites read `spec-results.json`.
- `qa/runner/core/outcome.ts:assessSuite` ignores rows outside the suite's cases and
  turns exit 77 with blocked rows into `blocked`.

## Core

- `receipt(id, observation, error)` (existing) for journey 1.
- `decision-goals.mjs`: the DST-gap goal additionally pins the literal criterion
  values (03:30 Chicago, 04:30 New York, one instant 08:30Z), checked by the
  independent consumer next to the Python zoneinfo oracle, so an oracle fault
  cannot hide a violation.
- `journeys.mjs`: `selectGoals(goals, only)` filters by `QA_BUSINESS_ONLY`; an unknown
  id is an error, not an empty pass.

## Tests (`qa/runner/qa18.test.mjs`)

- AC-1: receipt conversion keeps failures, rejects missing readback; the catalog
  suite lists exactly the id.
- AC-2: the oracle yields the literal criterion values; the consumer rejects a
  proof with 02:30/03:30-off values; selection keeps only the requested goal.
- AC-3: `run --target main --only <id>` selects each suite (plan) and each wrapper
  writes a verdict.
- Edge: both wrappers with unavailable Docker exit 77 with a blocked receipt and
  `teardown.json`.

## Decisions

- Reuse the existing drivers instead of duplicating provider and Cockpit logic.
- Docker-backed full runs happen on the Docker runner; this job proves blocking.
- The catalog text of `appointment-rebook-dst-gap` is translated to English.
