# QA-14483: Automate 3 http journeys

## Summary

Turn 3 specified http journeys into automated journeys that the nightly runner executes. Each journey already has its acceptance criteria in `qa/journeys/http/<journey>.md`.

## User stories

- As a SubKit maintainer I want the http journeys below to run every night, so that a regression on that surface opens a found-by-qa issue with evidence.

## Journeys

### 1. `auditor-scopes-mixed-resource-category-to-selected-types`

- Who: Workspace auditor
- Given: Signed v12.1.6 Engine on Managed Cloud Linux, synthetic fixtures, independent readback, verified teardown.
- When: Collect audit records for two selected resource types together, excluding a third recorded type under the same person and time window.
- Read back through: Published HTTP audit list and independent entry detail
- Then:
  - A multi-type audit query returns the union of task and API key changes, excluding the control user record written by the same actor.

### 2. `auditor-traces-api-origin-through-queue-execution`

- Who: Workspace auditor
- Given: Signed v12.1.6 Engine on Managed Cloud Linux, synthetic fixtures, independent readback, verified teardown.
- When: Reopen a queued API run, distinguishing the verified initiating API source from the immediate queue worker in the terminal audit event and excluding a synchronous control.
- Read back through: Published HTTP audit list and independent entry detail
- Then:
  - The asynchronous API run retains API origin and records queue as its immediate terminal execution source. The synchronous control has API as its immediate source.

### 3. `berlin-booking-cutoff`

- Who: Business operator
- Given: Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.
- When: Save a versioned workflow, approve it in the browser, run it with a fixed business input and read the result and the step back by their IDs.
- Read back through: Release Engine and public HTTP readback
- Then:
  - The earlier 02:30 (Europe/Berlin) on 27 October 2024 corresponds to 00:30 UTC.

## Rules

- Add or extend a harness under `qa/` and register it in `qa/journeys/catalog.json`: set the journey's `status` to `automated`, its `suite` to the suite name and list the id in that suite's `cases`.
- A suite follows the journey contract in `qa/runner/README.md`: it starts SubKit from `qa/coverage/release-pin.json`, isolates its Compose project, writes a receipt with one verdict per journey and tears everything down.
- Expected behaviour comes from the criteria above and the SubKit documentation, never from the current implementation.
- When SubKit violates a criterion, keep the journey, set `status` to `known-failing` and describe the defect in `reason`. Never weaken a criterion to make a journey pass.
- Regenerate `qa/journeys/**/*.md` with `bun qa/runner/cli.ts specs` and keep `bun test qa/runner` green.
- Write every new or changed journey text in English.
- Do not change product code under `apps/`, `packages/` or `scripts/`.

## Acceptance criteria

- AC-1: `auditor-scopes-mixed-resource-category-to-selected-types` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-2: `auditor-traces-api-origin-through-queue-execution` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-3: `berlin-booking-cutoff` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-4: `bun qa/runner/cli.ts run --target main --only <id>` runs each journey locally and writes its verdict.

## Edge cases

- When the environment cannot run a suite, the suite exits 77 and the runner reports the journey as `blocked`, not as `failed`.

## Out of scope

- Product fixes for the defects a journey finds; they follow as separate issues labelled `found-by-qa`.

## Open questions

- None.
