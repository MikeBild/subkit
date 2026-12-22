# QA-14479: Automate 3 http journeys

## Summary

Turn 3 specified http journeys into automated journeys that the nightly runner executes. Each journey already has its acceptance criteria in `qa/journeys/http/<journey>.md`.

## User stories

- As a SubKit maintainer I want the http journeys below to run every night, so that a regression on that surface opens a found-by-qa issue with evidence.

## Journeys

### 1. `auditor-identifies-used-api-key-after-rotation`

- Who: Workspace auditor
- Given: Signed v12.1.6 Engine on Managed Cloud Linux, synthetic fixtures, independent readback, verified teardown.
- When: Use a replacement key for the same person, revoke the original, and independently distinguish the existing events by the verified key that performed each action.
- Read back through: Published HTTP audit list and independent entry detail
- Then:
  - After rotation, filters by the original and replacement key distinguish the two events and entry details identify the verified key and same user.

### 2. `auditor-partitions-events-at-exact-utc-cutoff`

- Who: Workspace auditor
- Given: Signed v12.1.6 Engine on Managed Cloud Linux, synthetic fixtures, independent readback, verified teardown.
- When: Split a persisted audit window at the exact event timestamp and assign the boundary entry to the later window exactly once.
- Read back through: Published HTTP audit list and independent entry detail
- Then:
  - An audit row at the exposed timestamp is excluded by ts_to at that exact UTC instant and appears only in the following window.

### 3. `auditor-reopens-original-execution-caller-after-member-deactivation`

- Who: Workspace auditor
- Given: Managed Cloud Linux, signed v12.1.6 Engine, synthetic identities and isolated Compose resources.
- When: After deactivating an active member, reopen an existing workflow execution as an administrator and retain its stored caller identity.
- Read back through: HTTP
- Then:
  - Deactivating an active member preserves the successful execution and its stored caller when a different administrator reopens it.

## Rules

- Add or extend a harness under `qa/` and register it in `qa/journeys/catalog.json`: set the journey's `status` to `automated`, its `suite` to the suite name and list the id in that suite's `cases`.
- A suite follows the journey contract in `qa/runner/README.md`: it starts SubKit from `qa/coverage/release-pin.json`, isolates its Compose project, writes a receipt with one verdict per journey and tears everything down.
- Expected behaviour comes from the criteria above and the SubKit documentation, never from the current implementation.
- When SubKit violates a criterion, keep the journey, set `status` to `known-failing` and describe the defect in `reason`. Never weaken a criterion to make a journey pass.
- Regenerate `qa/journeys/**/*.md` with `bun qa/runner/cli.ts specs` and keep `bun test qa/runner` green.
- Write every new or changed journey text in English.
- Do not change product code under `apps/`, `packages/` or `scripts/`.

## Acceptance criteria

- AC-1: `auditor-identifies-used-api-key-after-rotation` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-2: `auditor-partitions-events-at-exact-utc-cutoff` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-3: `auditor-reopens-original-execution-caller-after-member-deactivation` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-4: `bun qa/runner/cli.ts run --target main --only <id>` runs each journey locally and writes its verdict.

## Edge cases

- When the environment cannot run a suite, the suite exits 77 and the runner reports the journey as `blocked`, not as `failed`.

## Out of scope

- Product fixes for the defects a journey finds; they follow as separate issues labelled `found-by-qa`.

## Open questions

- None.
