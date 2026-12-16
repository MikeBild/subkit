# QA-13: Automate 3 cli journeys

## Summary

Turn 3 specified cli journeys into automated journeys that the nightly runner executes. Each journey already has its acceptance criteria in `qa/journeys/cli/<journey>.md`.

## User stories

- As a SubKit maintainer I want the cli journeys below to run every night, so that a regression on that surface opens a found-by-qa issue with evidence.

## Journeys

### 1. `cli-concurrent-file-replacements-retain-three-readable-versions`

- Who: File curator
- Given: Signed v12.1.6 Linux CLI and Engine with isolated signed Compose services and synthetic data.
- When: Replace the same file from two simultaneously started CLI processes, and reopen the current bytes and each numbered version under a separate HTTP identity.
- Read back through: Signed Linux CLI and separate authenticated HTTP readback
- Then:
  - Two successful concurrent replacements preserve the original and both replacements as separate, readable versions under one file ID.

### 2. `cli-correct-invalid-upload-owner-before-transmitting-file`

- Who: Workspace CLI operator
- Given: A disposable SubKit installation built from the subject under test
- When: Correct a malformed file owner before any content is transmitted
- Read back through: CLI
- Then:
  - Correct a malformed file owner before any content is transmitted

### 3. `cli-deliver-export-with-declared-media-type`

- Who: CLI operator delivering a file
- Given: Signed Linux CLI with isolated loopback upload receiver. The receiver implements the release batch-create, transfer, finalize and existing-file readback contracts. Only client behavior is under test. No real Engine, live workspace or server-side deduplication was exercised.
- When: Run files upload export.bin --content-type application/json --json
- Read back through: Released Linux CLI and independent loopback HTTP receiver
- Then:
  - Publish a synthetic JSON export exceeding 5 MiB with a generic .bin filename and an explicitly chosen application/json media type. The independent receiver must store the exact bytes and receive that type in the transfer and registration.

## Rules

- Add or extend a harness under `qa/` and register it in `qa/journeys/catalog.json`: set the journey's `status` to `automated`, its `suite` to the suite name and list the id in that suite's `cases`.
- A suite follows the journey contract in `qa/runner/README.md`: it starts SubKit from `qa/coverage/release-pin.json`, isolates its Compose project, writes a receipt with one verdict per journey and tears everything down.
- Expected behaviour comes from the criteria above and the SubKit documentation, never from the current implementation.
- When SubKit violates a criterion, keep the journey, set `status` to `known-failing` and describe the defect in `reason`. Never weaken a criterion to make a journey pass.
- Regenerate `qa/journeys/**/*.md` with `bun qa/runner/cli.ts specs` and keep `bun test qa/runner` green.
- Write every new or changed journey text in English.
- Do not change product code under `apps/`, `packages/` or `scripts/`.

## Acceptance criteria

- AC-1: `cli-concurrent-file-replacements-retain-three-readable-versions` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-2: `cli-correct-invalid-upload-owner-before-transmitting-file` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-3: `cli-deliver-export-with-declared-media-type` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-4: `bun qa/runner/cli.ts run --target main --only <id>` runs each journey locally and writes its verdict.

## Edge cases

- When the environment cannot run a suite, the suite exits 77 and the runner reports the journey as `blocked`, not as `failed`.

## Out of scope

- Product fixes for the defects a journey finds; they follow as separate issues labelled `found-by-qa`.

## Open questions

- None.
