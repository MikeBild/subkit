# QA-14506: Automate 4 cli journeys

## Summary

Turn 4 specified cli journeys into automated journeys that the nightly runner executes. Each journey already has its acceptance criteria in `qa/journeys/cli/<journey>.md`.

## User stories

- As a SubKit maintainer I want the cli journeys below to run every night, so that a regression on that surface opens a found-by-qa issue with evidence.

## Journeys

### 1. `execution-idempotent-replay-crosses-cli-and-http`

- Who: Workflow operator
- Given: Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.
- When: Replay an HTTP-started execution using the same key, environment and input through the CLI.
- Read back through: HTTP + CLI
- Then:
  - A key first used in a direct HTTP call replays the original execution when sent by the CLI, and only one run exists.

### 2. `execution-stats-groups-start-channels-without-double-counting`

- Who: Workflow operator
- Given: Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.
- When: Group execution statistics by recorded launch channel.
- Read back through: HTTP + CLI
- Then:
  - Statistics group two CLI and one direct API run without duplication; the per-channel counts reconcile with the reopened executions.

### 3. `http-execution-stats-isolate-known-runs-by-window`

- Who: Workflow operator
- Given: Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.
- When: Read three individual executions through the signed CLI and request broad and narrow HTTP statistics windows.
- Read back through: HTTP + CLI
- Then:
  - A window beginning between the first and second runs and ending between the second and third counts only the second run.

### 4. `http-execution-stats-local-calendar-date-crosses-utc-midnight`

- Who: Workflow operator
- Given: Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.
- When: Read the same execution through the signed CLI and query its daily HTTP statistics in UTC and Pacific/Honolulu.
- Read back through: HTTP + CLI
- Then:
  - A daily report places one run under the requested local calendar date, even when that date differs from UTC, without changing the count.

## Rules

- Add or extend a harness under `qa/` and register it in `qa/journeys/catalog.json`: set the journey's `status` to `automated`, its `suite` to the suite name and list the id in that suite's `cases`.
- A suite follows the journey contract in `qa/runner/README.md`: it starts SubKit from `qa/coverage/release-pin.json`, isolates its Compose project, writes a receipt with one verdict per journey and tears everything down.
- Expected behaviour comes from the criteria above and the SubKit documentation, never from the current implementation.
- When SubKit violates a criterion, keep the journey, set `status` to `known-failing` and describe the defect in `reason`. Never weaken a criterion to make a journey pass.
- Regenerate `qa/journeys/**/*.md` with `bun qa/runner/cli.ts specs` and keep `bun test qa/runner` green.
- Write every new or changed journey text in English.
- Do not change product code under `apps/`, `packages/` or `scripts/`.

## Acceptance criteria

- AC-1: `execution-idempotent-replay-crosses-cli-and-http` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-2: `execution-stats-groups-start-channels-without-double-counting` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-3: `http-execution-stats-isolate-known-runs-by-window` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-4: `http-execution-stats-local-calendar-date-crosses-utc-midnight` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-5: `bun qa/runner/cli.ts run --target main --only <id>` runs each journey locally and writes its verdict.

## Edge cases

- When the environment cannot run a suite, the suite exits 77 and the runner reports the journey as `blocked`, not as `failed`.

## Out of scope

- Product fixes for the defects a journey finds; they follow as separate issues labelled `found-by-qa`.

## Open questions

- None.
