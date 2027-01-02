# QA-14524: Automate 2 http journeys

## Summary

Turn 2 specified http journeys into automated journeys that the nightly runner executes. Each journey already has its acceptance criteria in `qa/journeys/http/<journey>.md`.

## User stories

- As a SubKit maintainer I want the http journeys below to run every night, so that a regression on that surface opens a found-by-qa issue with evidence.

## Journeys

### 1. `intake-collector-recovers-from-invalid-json-attachment`

- Who: Inbox collector
- Given: Signed Engine v12.1.6 on Managed Cloud Linux, isolated synthetic data and independent authenticated readback.
- When: Submit malformed JSON labelled application/json, inspect the inventory with a second member, then correct the bytes using the same request ID.
- Read back through: HTTP with second member readback
- Then:
  - The malformed upload returns HTTP 422 content_type_mismatch and leaves neither an item nor a file. The corrected request stores exactly one item and the exact valid JSON.

### 2. `intake-collector-redacts-credential-in-persisted-original`

- Who: Intake contributor
- Given: Managed Cloud Linux; signed Engine and CLI, synthetic isolated workspace, Cockpit when applicable, built-in mock, and independent readback.
- When: Capture ordinary text together with a synthetic credential marker, then reopen with a different member.
- Read back through: Intake HTTP API
- Then:
  - Capture a synthetic credential marker and reopen both the captured original and item content to verify redaction.

## Rules

- Add or extend a harness under `qa/` and register it in `qa/journeys/catalog.json`: set the journey's `status` to `automated`, its `suite` to the suite name and list the id in that suite's `cases`.
- A suite follows the journey contract in `qa/runner/README.md`: it starts SubKit from `qa/coverage/release-pin.json`, isolates its Compose project, writes a receipt with one verdict per journey and tears everything down.
- Expected behaviour comes from the criteria above and the SubKit documentation, never from the current implementation.
- When SubKit violates a criterion, keep the journey, set `status` to `known-failing` and describe the defect in `reason`. Never weaken a criterion to make a journey pass.
- Regenerate `qa/journeys/**/*.md` with `bun qa/runner/cli.ts specs` and keep `bun test qa/runner` green.
- Write every new or changed journey text in English.
- Do not change product code under `apps/`, `packages/` or `scripts/`.

## Acceptance criteria

- AC-1: `intake-collector-recovers-from-invalid-json-attachment` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-2: `intake-collector-redacts-credential-in-persisted-original` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-3: `bun qa/runner/cli.ts run --target main --only <id>` runs each journey locally and writes its verdict.

## Edge cases

- When the environment cannot run a suite, the suite exits 77 and the runner reports the journey as `blocked`, not as `failed`.

## Out of scope

- Product fixes for the defects a journey finds; they follow as separate issues labelled `found-by-qa`.

## Open questions

- None.
