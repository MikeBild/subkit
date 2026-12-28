# QA-14503: Automate 4 http journeys

## Summary

Turn 4 specified http journeys into automated journeys that the nightly runner executes. Each journey already has its acceptance criteria in `qa/journeys/http/<journey>.md`.

## User stories

- As a SubKit maintainer I want the http journeys below to run every night, so that a regression on that surface opens a found-by-qa issue with evidence.

## Journeys

### 1. `chat-composer-member-can-stage-while-system-principal-cannot`

- Who: Member and automation administrator
- Given: Signed Engine v12.1.6 on Managed Cloud Linux, isolated synthetic data and independent authenticated readback.
- When: Use a system account key scoped to conversation read/write, then a member key, to stage the same file.
- Read back through: HTTP with independent member storage readback
- Then:
  - The system request gets HTTP 403 person_required and creates no file. The member request stages exactly one entry with the original bytes.

### 2. `chat-composer-recovers-pending-file-after-engine-restart`

- Who: Workspace member
- Given: Signed v12.1.6 Engine in Managed Cloud, synthetic workspace and independent HTTP credential.
- When: Claim a pending chat attachment after an Engine restart.
- Read back through: Documented HTTP API
- Then:
  - A still-valid staged attachment retains its pending ID, file ID and expiry after a real restart. The member can claim it and read the exact bytes.

### 3. `chat-composer-reopen-files-in-newest-first-order`

- Who: Workspace member
- Given: Signed v12.1.6 Engine in Managed Cloud, synthetic workspace and independent HTTP credential.
- When: Reopen the composer and see the pending files in newest-first order.
- Read back through: Documented HTTP API
- Then:
  - After staging three files at different times, a fresh reader sees exactly those pending IDs in reverse staging order. A new fourth file appears first without reordering the previous three.

### 4. `chat-member-reopen-explicit-compaction-summary`

- Who: Workspace member
- Given: Signed v12.1.6 Engine in Managed Cloud, synthetic workspace and independent HTTP credential.
- When: Reopen an explicitly compacted conversation together with its summary.
- Read back through: Documented HTTP API
- Then:
  - Compacting a conversation with keep_last set to one reports a positive collapse count. A separate read of the same conversation exposes the exact returned summary and retains the latest exchange in its transcript. A new turn still persists in that conversation.

## Rules

- Add or extend a harness under `qa/` and register it in `qa/journeys/catalog.json`: set the journey's `status` to `automated`, its `suite` to the suite name and list the id in that suite's `cases`.
- A suite follows the journey contract in `qa/runner/README.md`: it starts SubKit from `qa/coverage/release-pin.json`, isolates its Compose project, writes a receipt with one verdict per journey and tears everything down.
- Expected behaviour comes from the criteria above and the SubKit documentation, never from the current implementation.
- When SubKit violates a criterion, keep the journey, set `status` to `known-failing` and describe the defect in `reason`. Never weaken a criterion to make a journey pass.
- Regenerate `qa/journeys/**/*.md` with `bun qa/runner/cli.ts specs` and keep `bun test qa/runner` green.
- Write every new or changed journey text in English.
- Do not change product code under `apps/`, `packages/` or `scripts/`.

## Acceptance criteria

- AC-1: `chat-composer-member-can-stage-while-system-principal-cannot` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-2: `chat-composer-recovers-pending-file-after-engine-restart` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-3: `chat-composer-reopen-files-in-newest-first-order` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-4: `chat-member-reopen-explicit-compaction-summary` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-5: `bun qa/runner/cli.ts run --target main --only <id>` runs each journey locally and writes its verdict.

## Edge cases

- When the environment cannot run a suite, the suite exits 77 and the runner reports the journey as `blocked`, not as `failed`.

## Out of scope

- Product fixes for the defects a journey finds; they follow as separate issues labelled `found-by-qa`.

## Open questions

- None.
