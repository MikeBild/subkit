# QA-14511: Automate 2 cockpit journeys

## Summary

Turn 2 specified cockpit journeys into automated journeys that the nightly runner executes. Each journey already has its acceptance criteria in `qa/journeys/cockpit/<journey>.md`.

## User stories

- As a SubKit maintainer I want the cockpit journeys below to run every night, so that a regression on that surface opens a found-by-qa issue with evidence.

## Journeys

### 1. `chat-composer-remove-one-pending-entry-without-deleting-original`

- Who: Workspace member
- Given: Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.
- When: Remove one of two pending entries in the Cockpit.
- Read back through: Cockpit and the public HTTP read
- Then:
  - The other entry stays pending and both original files remain readable.

### 2. `chat-composer-restage-renews-without-duplicate`

- Who: Workspace member
- Given: Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.
- When: Stage a file that has already been claimed again, and then once more.
- Read back through: Cockpit and the public HTTP read
- Then:
  - The pending file stays unique (no duplicate pending entry) and its expiry is extended.

## Rules

- Add or extend a harness under `qa/` and register it in `qa/journeys/catalog.json`: set the journey's `status` to `automated`, its `suite` to the suite name and list the id in that suite's `cases`.
- A suite follows the journey contract in `qa/runner/README.md`: it starts SubKit from `qa/coverage/release-pin.json`, isolates its Compose project, writes a receipt with one verdict per journey and tears everything down.
- Expected behaviour comes from the criteria above and the SubKit documentation, never from the current implementation.
- When SubKit violates a criterion, keep the journey, set `status` to `known-failing` and describe the defect in `reason`. Never weaken a criterion to make a journey pass.
- Regenerate `qa/journeys/**/*.md` with `bun qa/runner/cli.ts specs` and keep `bun test qa/runner` green.
- Write every new or changed journey text in English.
- Do not change product code under `apps/`, `packages/` or `scripts/`.

## Acceptance criteria

- AC-1: `chat-composer-remove-one-pending-entry-without-deleting-original` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-2: `chat-composer-restage-renews-without-duplicate` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-3: `bun qa/runner/cli.ts run --target main --only <id>` runs each journey locally and writes its verdict.

## Edge cases

- When the environment cannot run a suite, the suite exits 77 and the runner reports the journey as `blocked`, not as `failed`.

## Out of scope

- Product fixes for the defects a journey finds; they follow as separate issues labelled `found-by-qa`.

## Open questions

- None.
