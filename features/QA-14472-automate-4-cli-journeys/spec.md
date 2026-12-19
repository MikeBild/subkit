# QA-14472: Automate 4 cli journeys

## Summary

Turn 4 specified cli journeys into automated journeys that the nightly runner executes. Each journey already has its acceptance criteria in `qa/journeys/cli/<journey>.md`.

## User stories

- As a SubKit maintainer I want the cli journeys below to run every night, so that a regression on that surface opens a found-by-qa issue with evidence.

## Journeys

### 1. `cli-download-uses-original-unicode-filename-by-default`

- Who: Document steward
- Given: Signatures and Linux binary checksums verified. Isolated signed Engine, Compose storage, synthetic credentials and independent loopback HTTP.
- When: Upload a CSV with accented and Japanese characters, spaces and literal percent text. Independently reread the stored name and bytes, then download using the default destination.
- Read back through: Signed Linux CLI and independent HTTP
- Then:
  - Default CLI download preserves the exact independent HTTP filename, including literal percent text and Unicode.

### 2. `cli-execution-window-partitions-offset-boundary`

- Who: Workflow history reader
- Given: Signed v12.1.6 Linux CLI and Engine with isolated signed Compose services and synthetic data.
- When: Run a saved workflow twice, then list executions in two adjacent CLI windows expressed in UTC+05:45. Independently query the equivalent UTC windows as a separate HTTP identity.
- Read back through: Signed Linux CLI and separate authenticated HTTP readback
- Then:
  - A UTC+05:45 window includes an execution at the lower start instant and excludes one at the upper instant. The adjacent window contains only the second execution.

### 3. `cli-expiring-key-recover-scheduled-caller`

- Who: Reporting operator
- Given: Signatures and Linux binary checksums verified. Isolated signed Engine, Compose storage, synthetic credentials and independent loopback HTTP.
- When: Run with a time-limited key before and after its real expiration, read authentication independently, and retry with a fresh key.
- Read back through: Signed Linux CLI and independent HTTP
- Then:
  - A working credential expires automatically, the CLI identifies an authentication failure and a fresh credential restores access.

### 4. `cli-file-inventory-recovers-at-maximum-page-size`

- Who: File inventory operator
- Given: Signed v12.1.6 Linux CLI and Engine with isolated signed Compose services and synthetic data.
- When: Request an inventory page of 101, recover with 100 and follow the continuation. Compare both pages and the complete set of fixture IDs against an independent HTTP identity.
- Read back through: Signed Linux CLI and separate authenticated HTTP readback
- Then:
  - Limit 101 returns HTTP 400 bad_request without a page. Limit 100 returns exactly 100 stored IDs and its continuation returns the one remaining file.

## Rules

- Add or extend a harness under `qa/` and register it in `qa/journeys/catalog.json`: set the journey's `status` to `automated`, its `suite` to the suite name and list the id in that suite's `cases`.
- A suite follows the journey contract in `qa/runner/README.md`: it starts SubKit from `qa/coverage/release-pin.json`, isolates its Compose project, writes a receipt with one verdict per journey and tears everything down.
- Expected behaviour comes from the criteria above and the SubKit documentation, never from the current implementation.
- When SubKit violates a criterion, keep the journey, set `status` to `known-failing` and describe the defect in `reason`. Never weaken a criterion to make a journey pass.
- Regenerate `qa/journeys/**/*.md` with `bun qa/runner/cli.ts specs` and keep `bun test qa/runner` green.
- Write every new or changed journey text in English.
- Do not change product code under `apps/`, `packages/` or `scripts/`.

## Acceptance criteria

- AC-1: `cli-download-uses-original-unicode-filename-by-default` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-2: `cli-execution-window-partitions-offset-boundary` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-3: `cli-expiring-key-recover-scheduled-caller` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-4: `cli-file-inventory-recovers-at-maximum-page-size` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-5: `bun qa/runner/cli.ts run --target main --only <id>` runs each journey locally and writes its verdict.

## Edge cases

- When the environment cannot run a suite, the suite exits 77 and the runner reports the journey as `blocked`, not as `failed`.

## Out of scope

- Product fixes for the defects a journey finds; they follow as separate issues labelled `found-by-qa`.

## Open questions

- None.
