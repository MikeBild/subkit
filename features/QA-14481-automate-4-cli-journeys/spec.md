# QA-14481: Automate 4 cli journeys

## Summary

Turn 4 specified cli journeys into automated journeys that the nightly runner executes. Each journey already has its acceptance criteria in `qa/journeys/cli/<journey>.md`.

## User stories

- As a SubKit maintainer I want the cli journeys below to run every night, so that a regression on that surface opens a found-by-qa issue with evidence.

## Journeys

### 1. `cli-knowledge-source-lifecycle`

- Who: Knowledge curator
- Given: Synthetic knowledge in an isolated Cloud Linux tenant. Real-provider semantic search was outside scope. The bundle used topic.md because the root index is deliberately skipped.
- When: CLI create and rename; HTTP readback confirms identity and the new name; supported HTTP delete returns deleted:true and the next GET returns 404.
- Read back through: Released CLI and public HTTP API
- Then:
  - After the rename, the single-item read returns the original source ID with the new name. After a confirmed delete, the same read returns HTTP 404.

### 2. `cli-package-transfer-and-reconcile-local-changes`

- Who: Workspace operator
- Given: Two isolated workspaces, a synthetic connector and an unpublished workflow. Export, cancellation, installation and reconciliation belong to one goal.
- When: Export a selective ZIP, cancel the preview, then install it and, after a local edit, import it again.
- Read back through: CLI and HTTP
- Then:
  - Only the selected artifacts and their required dependency are imported. Cancelling installs nothing; a repeated import and a conflict do not overwrite local changes.

### 3. `cli-recover-from-wrong-workflow-input-type`

- Who: Workflow operator
- Given: Signed v12.1.6 Linux CLI and Engine with isolated signed Compose services and synthetic data.
- When: Start a saved workflow by CLI with a number where its schema requires text. Retry with the correct Unicode string and read both execution histories separately.
- Read back through: Signed Linux CLI and separate authenticated HTTP readback
- Then:
  - An invalid input type returns HTTP 400 input_schema_violation and leaves no new execution. The corrected input succeeds and leaves exactly one execution.

### 4. `cli-rename-file-at-openapi-unicode-length-limit`

- Who: File curator
- Given: Signed v12.1.6 Linux CLI and Engine with isolated signed Compose services and synthetic data.
- When: Rename a stored file to 255 characters through the CLI, then attempt 256. Read the name, ID and downloaded bytes independently after both requests.
- Read back through: Signed Linux CLI and separate authenticated HTTP readback
- Then:
  - A filename of exactly 255 characters is saved, including multibyte characters. A 256-character attempt receives HTTP 400 bad_request and preserves the accepted name and bytes.

## Rules

- Add or extend a harness under `qa/` and register it in `qa/journeys/catalog.json`: set the journey's `status` to `automated`, its `suite` to the suite name and list the id in that suite's `cases`.
- A suite follows the journey contract in `qa/runner/README.md`: it starts SubKit from `qa/coverage/release-pin.json`, isolates its Compose project, writes a receipt with one verdict per journey and tears everything down.
- Expected behaviour comes from the criteria above and the SubKit documentation, never from the current implementation.
- When SubKit violates a criterion, keep the journey, set `status` to `known-failing` and describe the defect in `reason`. Never weaken a criterion to make a journey pass.
- Regenerate `qa/journeys/**/*.md` with `bun qa/runner/cli.ts specs` and keep `bun test qa/runner` green.
- Write every new or changed journey text in English.
- Do not change product code under `apps/`, `packages/` or `scripts/`.

## Acceptance criteria

- AC-1: `cli-knowledge-source-lifecycle` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-2: `cli-package-transfer-and-reconcile-local-changes` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-3: `cli-recover-from-wrong-workflow-input-type` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-4: `cli-rename-file-at-openapi-unicode-length-limit` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-5: `bun qa/runner/cli.ts run --target main --only <id>` runs each journey locally and writes its verdict.

## Edge cases

- When the environment cannot run a suite, the suite exits 77 and the runner reports the journey as `blocked`, not as `failed`.

## Out of scope

- Product fixes for the defects a journey finds; they follow as separate issues labelled `found-by-qa`.

## Open questions

- None.
