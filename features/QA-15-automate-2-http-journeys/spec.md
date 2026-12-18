# QA-15: Automate 2 http journeys

## Summary

Turn 2 specified http journeys into automated journeys that the nightly runner executes. Each journey already has its acceptance criteria in `qa/journeys/http/<journey>.md`.

## User stories

- As a SubKit maintainer I want the http journeys below to run every night, so that a regression on that surface opens a found-by-qa issue with evidence.

## Journeys

### 1. `api-caller-keeps-active-turn-after-second-key-conflict`

- Who: Public API caller with a configured caller budget
- Given: Managed Cloud, signed v12.1.6 Engine, synthetic OIDC caller, disposable PostgreSQL and S3-compatible store, independently gated synthetic HTTP provider.
- When: Hold the first provider request for one caller-budget unit, submit a second idempotency key for that unit, replay the original request, release the provider, and reopen the original result and history.
- Read back through: Public HTTP and independent synthetic HTTP provider
- Then:
  - The caller-budget API refuses a different key for a running unit with HTTP 409 turn_busy and stores no second execution. It replays the original key, and the original run finishes.

### 2. `api-caller-replays-accepted-execution-after-lost-response-and-engine-crash`

- Who: Public API caller recovering an uncertain write
- Given: Managed Cloud, signed Linux Engine, synthetic approved workflow, independent operator readback, intentional response loss in a local fixture and Engine process crash after the accepted execution has settled.
- When: Lose the response after the Engine accepts an approved write, let the independent receiver record the outcome, kill and restart the Engine, then retry using the same Idempotency-Key and reopen the execution.
- Read back through: Public execution HTTP API, independent synthetic HTTP receiver, Engine process and boot status
- Then:
  - After an accepted execution loses its response and the Engine crashes, sending the same Idempotency-Key to the recovered Engine returns the original ID and does not start a second execution or dispatch.

## Rules

- Add or extend a harness under `qa/` and register it in `qa/journeys/catalog.json`: set the journey's `status` to `automated`, its `suite` to the suite name and list the id in that suite's `cases`.
- A suite follows the journey contract in `qa/runner/README.md`: it starts SubKit from `qa/coverage/release-pin.json`, isolates its Compose project, writes a receipt with one verdict per journey and tears everything down.
- Expected behaviour comes from the criteria above and the SubKit documentation, never from the current implementation.
- When SubKit violates a criterion, keep the journey, set `status` to `known-failing` and describe the defect in `reason`. Never weaken a criterion to make a journey pass.
- Regenerate `qa/journeys/**/*.md` with `bun qa/runner/cli.ts specs` and keep `bun test qa/runner` green.
- Write every new or changed journey text in English.
- Do not change product code under `apps/`, `packages/` or `scripts/`.

## Acceptance criteria

- AC-1: `api-caller-keeps-active-turn-after-second-key-conflict` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-2: `api-caller-replays-accepted-execution-after-lost-response-and-engine-crash` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-3: `bun qa/runner/cli.ts run --target main --only <id>` runs each journey locally and writes its verdict.

## Edge cases

- When the environment cannot run a suite, the suite exits 77 and the runner reports the journey as `blocked`, not as `failed`.

## Out of scope

- Product fixes for the defects a journey finds; they follow as separate issues labelled `found-by-qa`.

## Open questions

- None.
