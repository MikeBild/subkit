# QA-18: Automate 2 http journeys

## Summary

Turn 2 specified http journeys into automated journeys that the nightly runner executes. Each journey already has its acceptance criteria in `qa/journeys/http/<journey>.md`.

## User stories

- As a SubKit maintainer I want the http journeys below to run every night, so that a regression on that surface opens a found-by-qa issue with evidence.

## Journeys

### 1. `api-caller-reuses-budgeted-unit-after-cancellation-request`

- Who: Public API caller with a configured caller budget
- Given: Managed Cloud, signed Linux Engine, synthetic OIDC user and an independent HTTP provider with a gated original request.
- When: Keep the original provider response withheld, verify a second key receives 409, request cancellation, and submit a fresh key for the same unit while the old receipt is still withheld.
- Read back through: Public execution HTTP API and independent gated HTTP provider
- Then:
  - A different key receives HTTP 409 turn_busy until the caller requests cancellation. The same unit accepts a fresh key after cancellation is requested, even while the former upstream response is withheld.

### 2. `appointment-rebook-dst-gap`

- Who: Financial auditor and appointment operator
- Given: Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.
- When: Enter 02:30 Chicago time on the day of the spring DST change, first without a resolution, then choose the later point in time and check the recipient view in New York.
- Read back through: Approved workflow and independent read-back of the result
- Then:
  - The nonexistent local time is rejected. The correction yields 03:30 Chicago and 04:30 New York for the same point in time.

## Rules

- Add or extend a harness under `qa/` and register it in `qa/journeys/catalog.json`: set the journey's `status` to `automated`, its `suite` to the suite name and list the id in that suite's `cases`.
- A suite follows the journey contract in `qa/runner/README.md`: it starts SubKit from `qa/coverage/release-pin.json`, isolates its Compose project, writes a receipt with one verdict per journey and tears everything down.
- Expected behaviour comes from the criteria above and the SubKit documentation, never from the current implementation.
- When SubKit violates a criterion, keep the journey, set `status` to `known-failing` and describe the defect in `reason`. Never weaken a criterion to make a journey pass.
- Regenerate `qa/journeys/**/*.md` with `bun qa/runner/cli.ts specs` and keep `bun test qa/runner` green.
- Write every new or changed journey text in English.
- Do not change product code under `apps/`, `packages/` or `scripts/`.

## Acceptance criteria

- AC-1: `api-caller-reuses-budgeted-unit-after-cancellation-request` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-2: `appointment-rebook-dst-gap` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-3: `bun qa/runner/cli.ts run --target main --only <id>` runs each journey locally and writes its verdict.

## Edge cases

- When the environment cannot run a suite, the suite exits 77 and the runner reports the journey as `blocked`, not as `failed`.

## Out of scope

- Product fixes for the defects a journey finds; they follow as separate issues labelled `found-by-qa`.

## Open questions

- None.
