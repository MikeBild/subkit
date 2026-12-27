# QA-14498: Automate 2 cli journeys

## Summary

Turn 2 specified cli journeys into automated journeys that the nightly runner executes. Each journey already has its acceptance criteria in `qa/journeys/cli/<journey>.md`.

## User stories

- As a SubKit maintainer I want the cli journeys below to run every night, so that a regression on that surface opens a found-by-qa issue with evidence.

## Journeys

### 1. `cli-vault-reveal-requires-confirmation-and-audits`

- Who: Vault administrator
- Given: Signatures and Linux binary checksums verified. Isolated signed Engine, Compose storage, synthetic credentials and independent loopback HTTP.
- When: Add a synthetic value via stdin. Attempt reveal without confirmation, then explicitly confirm and read item activity and audit history over HTTP.
- Read back through: Signed Linux CLI and independent HTTP
- Then:
  - A secret is masked in metadata, reveal without confirmation discloses nothing and adds no reveal event, and the confirmed reveal records exactly one correlated event.

### 2. `cli-workflow-result-prefers-declared-markdown-over-fallback`

- Who: Workflow report reader
- Given: Signed v12.1.6 Linux CLI and Engine with isolated signed Compose services and synthetic data.
- When: Run an approved workflow with a declared text/markdown field and a competing result_markdown field, then reopen the stored report through a separate authenticated HTTP identity.
- Read back through: Signed Linux CLI and separate authenticated HTTP readback
- Then:
  - When a successful run emits both a declared text/markdown field and result_markdown, the stored report is the declared field.

## Rules

- Add or extend a harness under `qa/` and register it in `qa/journeys/catalog.json`: set the journey's `status` to `automated`, its `suite` to the suite name and list the id in that suite's `cases`.
- A suite follows the journey contract in `qa/runner/README.md`: it starts SubKit from `qa/coverage/release-pin.json`, isolates its Compose project, writes a receipt with one verdict per journey and tears everything down.
- Expected behaviour comes from the criteria above and the SubKit documentation, never from the current implementation.
- When SubKit violates a criterion, keep the journey, set `status` to `known-failing` and describe the defect in `reason`. Never weaken a criterion to make a journey pass.
- Regenerate `qa/journeys/**/*.md` with `bun qa/runner/cli.ts specs` and keep `bun test qa/runner` green.
- Write every new or changed journey text in English.
- Do not change product code under `apps/`, `packages/` or `scripts/`.

## Acceptance criteria

- AC-1: `cli-vault-reveal-requires-confirmation-and-audits` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-2: `cli-workflow-result-prefers-declared-markdown-over-fallback` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-3: `bun qa/runner/cli.ts run --target main --only <id>` runs each journey locally and writes its verdict.

## Edge cases

- When the environment cannot run a suite, the suite exits 77 and the runner reports the journey as `blocked`, not as `failed`.

## Out of scope

- Product fixes for the defects a journey finds; they follow as separate issues labelled `found-by-qa`.

## Open questions

- None.
