# QA-14486: Automate 4 cli journeys

## Summary

Turn 4 specified cli journeys into automated journeys that the nightly runner executes. Each journey already has its acceptance criteria in `qa/journeys/cli/<journey>.md`.

## User stories

- As a SubKit maintainer I want the cli journeys below to run every night, so that a regression on that surface opens a found-by-qa issue with evidence.

## Journeys

### 1. `cli-reopen-observation-after-disconnected-workflow-follow`

- Who: Dispatch operator
- Given: Signatures and Linux binary checksums verified. Isolated signed Engine, Compose storage, synthetic credentials and independent loopback HTTP.
- When: Cut only the CLI stream while a saved workflow is still running. Release its receiver and open a fresh tail for the original execution ID.
- Read back through: Signed Linux CLI and independent HTTP
- Then:
  - Losing the original CLI stream cannot cancel the execution. A new tail process can read its terminal event.

### 2. `cli-reopen-transformed-business-output`

- Who: Dispatch reporting operator
- Given: A disposable SubKit installation built from the subject under test
- When: Reopen the final transformed dispatch report in a fresh CLI process
- Read back through: CLI
- Then:
  - Reopen the final transformed dispatch report in a fresh CLI process

### 3. `cli-replace-file-at-inline-byte-cap-preserving-history`

- Who: File curator
- Given: Signed v12.1.6 Linux CLI and Engine with isolated signed Compose services and synthetic data.
- When: Replace a stored file by CLI with exactly 5 MiB of synthetic bytes. Reopen current and historical content over HTTP under the same file ID.
- Read back through: Signed Linux CLI and separate authenticated HTTP readback
- Then:
  - Replacing a file with exactly 5 MiB succeeds on its original ID. The current bytes match the replacement and the earlier version still returns the original bytes.

### 4. `cli-resave-identical-workflow-definition-without-version-rotation`

- Who: Workflow maintainer
- Given: Signed v12.1.6 Linux CLI and Engine with isolated signed Compose services and synthetic data.
- When: Submit the same repository definition and then a revision with a changed transform. Reopen the revision history after each submission through separate HTTP.
- Read back through: Signed Linux CLI and separate authenticated HTTP readback
- Then:
  - Reapplying the exact same definition retains its workflow ID and ordered history. Editing a transform creates exactly one new version on that same workflow.

## Rules

- Add or extend a harness under `qa/` and register it in `qa/journeys/catalog.json`: set the journey's `status` to `automated`, its `suite` to the suite name and list the id in that suite's `cases`.
- A suite follows the journey contract in `qa/runner/README.md`: it starts SubKit from `qa/coverage/release-pin.json`, isolates its Compose project, writes a receipt with one verdict per journey and tears everything down.
- Expected behaviour comes from the criteria above and the SubKit documentation, never from the current implementation.
- When SubKit violates a criterion, keep the journey, set `status` to `known-failing` and describe the defect in `reason`. Never weaken a criterion to make a journey pass.
- Regenerate `qa/journeys/**/*.md` with `bun qa/runner/cli.ts specs` and keep `bun test qa/runner` green.
- Write every new or changed journey text in English.
- Do not change product code under `apps/`, `packages/` or `scripts/`.

## Acceptance criteria

- AC-1: `cli-reopen-observation-after-disconnected-workflow-follow` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-2: `cli-reopen-transformed-business-output` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-3: `cli-replace-file-at-inline-byte-cap-preserving-history` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-4: `cli-resave-identical-workflow-definition-without-version-rotation` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-5: `bun qa/runner/cli.ts run --target main --only <id>` runs each journey locally and writes its verdict.

## Edge cases

- When the environment cannot run a suite, the suite exits 77 and the runner reports the journey as `blocked`, not as `failed`.

## Out of scope

- Product fixes for the defects a journey finds; they follow as separate issues labelled `found-by-qa`.

## Open questions

- None.
