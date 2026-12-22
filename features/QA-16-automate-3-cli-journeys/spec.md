# QA-16: Automate 3 cli journeys

## Summary

Turn 3 specified cli journeys into automated journeys that the nightly runner executes. Each journey already has its acceptance criteria in `qa/journeys/cli/<journey>.md`.

## User stories

- As a SubKit maintainer I want the cli journeys below to run every night, so that a regression on that surface opens a found-by-qa issue with evidence.

## Journeys

### 1. `cli-deliver-two-distinct-named-documents-in-one-run`

- Who: Receiving clerk
- Given: A disposable SubKit installation built from the subject under test
- When: Pass the purchase order and matching receipt as two document inputs in one saved run
- Read back through: CLI
- Then:
  - Pass the purchase order and matching receipt as two document inputs in one saved run

### 2. `cli-download-binary-to-slow-pipeline-without-corruption`

- Who: Warehouse processing operator
- Given: Signatures and Linux binary checksums verified. Isolated signed Engine, Compose storage, synthetic credentials and independent loopback HTTP.
- When: Pipe download --output - to a throttled consumer, then compare the complete stream with an independent HTTP download and the original byte hash.
- Read back through: Signed Linux CLI and independent HTTP
- Then:
  - On stdout, a slower downstream consumer receives the whole binary document without CLI progress text.

### 3. `cli-download-invalid-destination-reports-recoverable-error`

- Who: Warehouse operator
- Given: A disposable SubKit installation built from the subject under test
- When: Recover from an invalid local file-download destination
- Read back through: CLI
- Then:
  - Recover from an invalid local file-download destination

## Rules

- Add or extend a harness under `qa/` and register it in `qa/journeys/catalog.json`: set the journey's `status` to `automated`, its `suite` to the suite name and list the id in that suite's `cases`.
- A suite follows the journey contract in `qa/runner/README.md`: it starts SubKit from `qa/coverage/release-pin.json`, isolates its Compose project, writes a receipt with one verdict per journey and tears everything down.
- Expected behaviour comes from the criteria above and the SubKit documentation, never from the current implementation.
- When SubKit violates a criterion, keep the journey, set `status` to `known-failing` and describe the defect in `reason`. Never weaken a criterion to make a journey pass.
- Regenerate `qa/journeys/**/*.md` with `bun qa/runner/cli.ts specs` and keep `bun test qa/runner` green.
- Write every new or changed journey text in English.
- Do not change product code under `apps/`, `packages/` or `scripts/`.

## Acceptance criteria

- AC-1: `cli-deliver-two-distinct-named-documents-in-one-run` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-2: `cli-download-binary-to-slow-pipeline-without-corruption` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-3: `cli-download-invalid-destination-reports-recoverable-error` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-4: `bun qa/runner/cli.ts run --target main --only <id>` runs each journey locally and writes its verdict.

## Edge cases

- When the environment cannot run a suite, the suite exits 77 and the runner reports the journey as `blocked`, not as `failed`.

## Out of scope

- Product fixes for the defects a journey finds; they follow as separate issues labelled `found-by-qa`.

## Open questions

- None.
