# QA-15 design

Keep automation changes under qa/ as required by the repository rules.

## Components and edges

Register two receipt suites, each wrapping the existing exploratory driver and
its signed-release Compose launcher. Retain the independent gated provider,
receiver ledger, HTTP history/result readback and controlled SIGKILL/restart.
Use server mode for both scenarios, with synthetic operator authentication.
The wrapper checks Docker and Chromium before starting resources, returns 77
with a blocked receipt when unavailable, and translates driver observations into
one verdict. Failed assertions remain failures; missing observations cannot pass.

## Inputs and triggers

- qa/runner/core/plan.ts:selectedCases selects automated catalog entries for main/release.
- qa/runner/adapters/suite.ts:executeSuite supplies QA_PROJECT, ports and subject env,
  appends the evidence directory and reads spec-results.json for receipt suites.
- qa/release-pin.sh resolves the runner-selected pin; qa/release.py verifies assets.
- Existing drivers: qa/exploratory/operator-caller-turn-conflict/journey.mjs and
  qa/exploratory/operator-replay-after-crash/journey.mjs.

## Core

receipt(id, observation, error) returns {cases}: preserves expected/actual failures,
requires a complete correlated observation for pass, and reports interruptions.
Shell edges own processes and Compose cleanup; HTTP edges remain in the drivers.

## Tests

- AC-1/AC-2: receipt conversion preserves independent observations and failures;
  incomplete evidence and interrupted assertions cannot pass.
- AC-3: catalog selection and real CLI --only produce a verdict for each ID.
- Edge: execute each wrapper with unavailable Docker; require exit 77, blocked
  receipt and teardown evidence. Run full runner tests and factory checks.
- Docker-backed full journeys run on the Docker runner; this job proves blocking.

## Decisions

Reuse exploratory drivers rather than duplicate their provider/receiver logic.
Current signed main is the target; v12.1.6 is historical per the approved check.
No product changes, shared runner changes, or acceptance-criterion changes.

## Acceptance rework: synthetic bootstrap

Both isolated production Engine commands must explicitly set SUBKIT_ALLOW_MOCK=1
alongside LLM_PROVIDER=mock. The crash fixture uses the same start function before
and after SIGKILL. Regression tests execute those clean environments with printenv
at the Engine boundary, so an ambient setting cannot hide a missing opt-in.
Direct verification uses the job PostgreSQL and S3 with unchanged journey drivers;
Compose isolation and teardown still require the Docker runner.

## Acceptance rework: subject version

The shared wrapper preserves QA_RELEASE from the runner's installSubject output.
Standalone invocations add QA_PIN_VERSION to the pin metadata before handing it
to the child launcher. The CLI version guard remains unchanged and still rejects
a different package version. Regression tests run the wrapper and version guard
with runner-generated main/release metadata and a standalone pin for both drivers.
