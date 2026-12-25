# QA-14494: Automate 2 http journeys

## Summary

Turn 2 specified http journeys into automated journeys that the nightly runner executes. Each journey already has its acceptance criteria in `qa/journeys/http/<journey>.md`.

## User stories

- As a SubKit maintainer I want the http journeys below to run every night, so that a regression on that surface opens a found-by-qa issue with evidence.

## Journeys

### 1. `chat-composer-claim-entire-tray-without-selection`

- Who: Workspace member
- Given: Signed v12.1.6 Engine in Managed Cloud, synthetic workspace and independent HTTP credential.
- When: Claim all waiting attachments into one chat without selecting individual files
- Read back through: Documented HTTP API
- Then:
  - A claim that omits ids links every waiting file to the chosen chat and empties the member's tray while a second untouched chat remains empty.

### 2. `chat-composer-concurrent-claim-keeps-single-destination`

- Who: Workspace member
- Given: A disposable SubKit installation built from the subject under test
- When: Assign the same waiting file to only one chat when it is claimed concurrently
- Read back through: HTTP
- Then:
  - The same waiting file is assigned to only one chat when it is claimed concurrently.

## Rules

- Add or extend a harness under `qa/` and register it in `qa/journeys/catalog.json`: set the journey's `status` to `automated`, its `suite` to the suite name and list the id in that suite's `cases`.
- A suite follows the journey contract in `qa/runner/README.md`: it starts SubKit from `qa/coverage/release-pin.json`, isolates its Compose project, writes a receipt with one verdict per journey and tears everything down.
- Expected behaviour comes from the criteria above and the SubKit documentation, never from the current implementation.
- When SubKit violates a criterion, keep the journey, set `status` to `known-failing` and describe the defect in `reason`. Never weaken a criterion to make a journey pass.
- Regenerate `qa/journeys/**/*.md` with `bun qa/runner/cli.ts specs` and keep `bun test qa/runner` green.
- Write every new or changed journey text in English.
- Do not change product code under `apps/`, `packages/` or `scripts/`.

## Acceptance criteria

- AC-1: `chat-composer-claim-entire-tray-without-selection` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-2: `chat-composer-concurrent-claim-keeps-single-destination` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-3: `bun qa/runner/cli.ts run --target main --only <id>` runs each journey locally and writes its verdict.

## Edge cases

- When the environment cannot run a suite, the suite exits 77 and the runner reports the journey as `blocked`, not as `failed`.

## Out of scope

- Product fixes for the defects a journey finds; they follow as separate issues labelled `found-by-qa`.

## Open questions

- None.
