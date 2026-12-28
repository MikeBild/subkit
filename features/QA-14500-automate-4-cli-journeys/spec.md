# QA-14500: Automate 4 cli journeys

## Summary

Turn 4 specified cli journeys into automated journeys that the nightly runner executes. Each journey already has its acceptance criteria in `qa/journeys/cli/<journey>.md`.

## User stories

- As a SubKit maintainer I want the cli journeys below to run every night, so that a regression on that surface opens a found-by-qa issue with evidence.

## Journeys

### 1. `connector-cli-maintain-saved-metadata`

- Who: Connector administrator
- Given: Isolated metadata check. The egress policy allows no delivery.
- When: Create a connector without a delivery test, rename it, and change its target and its check path.
- Read back through: CLI
- Then:
  - An independent read shows the requested changes and all other metadata unchanged.

### 2. `engine-installer-linux-pin-matches-signed-cli-version`

- Who: Release operator
- Given: Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.
- When: Read the Linux installer and query the version of the separately verified CLI binary.
- Read back through: HTTP + CLI
- Then:
  - The Linux installer defaults to the serving release and offers the configured Engine bundle, matching the independently verified CLI version.

### 3. `execution-draft-run-leaves-saved-workflow-inventory-untouched`

- Who: Workflow operator
- Given: Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.
- When: Run an unsaved definition from the signed CLI.
- Read back through: HTTP + CLI
- Then:
  - A CLI draft completes and can be reopened as an execution, without adding its definition to the saved inventory.

### 4. `execution-history-preserves-original-start-channel`

- Who: Workflow operator
- Given: Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.
- When: Launch through CLI and HTTP and read history by source.
- Read back through: HTTP + CLI
- Then:
  - A workflow history retains the original CLI and API channels and separates their runs when filtered.

## Rules

- Add or extend a harness under `qa/` and register it in `qa/journeys/catalog.json`: set the journey's `status` to `automated`, its `suite` to the suite name and list the id in that suite's `cases`.
- A suite follows the journey contract in `qa/runner/README.md`: it starts SubKit from `qa/coverage/release-pin.json`, isolates its Compose project, writes a receipt with one verdict per journey and tears everything down.
- Expected behaviour comes from the criteria above and the SubKit documentation, never from the current implementation.
- When SubKit violates a criterion, keep the journey, set `status` to `known-failing` and describe the defect in `reason`. Never weaken a criterion to make a journey pass.
- Regenerate `qa/journeys/**/*.md` with `bun qa/runner/cli.ts specs` and keep `bun test qa/runner` green.
- Write every new or changed journey text in English.
- Do not change product code under `apps/`, `packages/` or `scripts/`.

## Acceptance criteria

- AC-1: `connector-cli-maintain-saved-metadata` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-2: `engine-installer-linux-pin-matches-signed-cli-version` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-3: `execution-draft-run-leaves-saved-workflow-inventory-untouched` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-4: `execution-history-preserves-original-start-channel` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-5: `bun qa/runner/cli.ts run --target main --only <id>` runs each journey locally and writes its verdict.

## Edge cases

- When the environment cannot run a suite, the suite exits 77 and the runner reports the journey as `blocked`, not as `failed`.

## Out of scope

- Product fixes for the defects a journey finds; they follow as separate issues labelled `found-by-qa`.

## Open questions

- None.
