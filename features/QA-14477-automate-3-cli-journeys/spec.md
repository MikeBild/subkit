# QA-14477: Automate 3 cli journeys

## Summary

Turn 3 specified cli journeys into automated journeys that the nightly runner executes. Each journey already has its acceptance criteria in `qa/journeys/cli/<journey>.md`.

## User stories

- As a SubKit maintainer I want the cli journeys below to run every night, so that a regression on that surface opens a found-by-qa issue with evidence.

## Journeys

### 1. `cli-force-retransmission-of-known-content`

- Who: CLI operator delivering a file
- Given: A disposable SubKit installation built from the subject under test
- When: Force a fresh transfer of a previously delivered file
- Read back through: CLI
- Then:
  - Force a fresh transfer of a previously delivered file

### 2. `cli-issue-least-privilege-key-once`

- Who: Workspace administrator
- Given: Signatures and Linux binary checksums verified. Isolated signed Engine, Compose storage, synthetic credentials and independent loopback HTTP.
- When: Create a workflow:read key, read its saved grants independently, and test both read and write with a separate HTTP caller.
- Read back through: Signed Linux CLI and independent HTTP
- Then:
  - A named key works for workflow reads and cannot change workflows. The key value is shown only at issuance.

### 3. `cli-knowledge-restore-bundle`

- Who: Knowledge curator
- Given: Synthetic knowledge in an isolated Cloud Linux tenant. Real-provider semantic search was outside scope. The bundle used topic.md because the root index is deliberately skipped.
- When: Reimport the changed topic as version 2 on the same source, restore version 1 as current version 3, and independently verify the original content hash.
- Read back through: Released CLI and public HTTP API
- Then:
  - After the reimport and the restore, the source ID stays the same. The third version is current and its content hash equals that of the first version.

## Rules

- Add or extend a harness under `qa/` and register it in `qa/journeys/catalog.json`: set the journey's `status` to `automated`, its `suite` to the suite name and list the id in that suite's `cases`.
- A suite follows the journey contract in `qa/runner/README.md`: it starts SubKit from `qa/coverage/release-pin.json`, isolates its Compose project, writes a receipt with one verdict per journey and tears everything down.
- Expected behaviour comes from the criteria above and the SubKit documentation, never from the current implementation.
- When SubKit violates a criterion, keep the journey, set `status` to `known-failing` and describe the defect in `reason`. Never weaken a criterion to make a journey pass.
- Regenerate `qa/journeys/**/*.md` with `bun qa/runner/cli.ts specs` and keep `bun test qa/runner` green.
- Write every new or changed journey text in English.
- Do not change product code under `apps/`, `packages/` or `scripts/`.

## Acceptance criteria

- AC-1: `cli-force-retransmission-of-known-content` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-2: `cli-issue-least-privilege-key-once` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-3: `cli-knowledge-restore-bundle` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-4: `bun qa/runner/cli.ts run --target main --only <id>` runs each journey locally and writes its verdict.

## Edge cases

- When the environment cannot run a suite, the suite exits 77 and the runner reports the journey as `blocked`, not as `failed`.

## Out of scope

- Product fixes for the defects a journey finds; they follow as separate issues labelled `found-by-qa`.

## Open questions

- None.
