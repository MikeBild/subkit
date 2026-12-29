# QA-14507: Automate 2 cli journeys

## Summary

Turn 2 specified cli journeys into automated journeys that the nightly runner executes. Each journey already has its acceptance criteria in `qa/journeys/cli/<journey>.md`.

## User stories

- As a SubKit maintainer I want the cli journeys below to run every night, so that a regression on that surface opens a found-by-qa issue with evidence.

## Journeys

### 1. `intake-cli-default-selects-personal-category`

- Who: Workspace member
- Given: Signed v12.1.6 on Managed Linux. Two separate synthetic workspaces, each with two real members and fresh CLI/HTTP reads.
- When: Set the personal defaults of both members, then compare the CLI list without a category against independent HTTP read probes.
- Read back through: CLI and HTTP
- Then:
  - The changed personal default category determines the unfiltered intake CLI list. A second person's setting stays intact.

### 2. `intake-cli-move-preserves-original-item`

- Who: Workspace member
- Given: Signed v12.1.6 on Managed Linux. Two separate synthetic workspaces, each with two real members and fresh CLI/HTTP reads.
- When: Move a selected item in the terminal and read both categories from a different session.
- Read back through: CLI and HTTP
- Then:
  - The selected item appears in the target category under the same ID with its title and original unchanged. The neighbouring item stays where it was.

## Rules

- Add or extend a harness under `qa/` and register it in `qa/journeys/catalog.json`: set the journey's `status` to `automated`, its `suite` to the suite name and list the id in that suite's `cases`.
- A suite follows the journey contract in `qa/runner/README.md`: it starts SubKit from `qa/coverage/release-pin.json`, isolates its Compose project, writes a receipt with one verdict per journey and tears everything down.
- Expected behaviour comes from the criteria above and the SubKit documentation, never from the current implementation.
- When SubKit violates a criterion, keep the journey, set `status` to `known-failing` and describe the defect in `reason`. Never weaken a criterion to make a journey pass.
- Regenerate `qa/journeys/**/*.md` with `bun qa/runner/cli.ts specs` and keep `bun test qa/runner` green.
- Write every new or changed journey text in English.
- Do not change product code under `apps/`, `packages/` or `scripts/`.

## Acceptance criteria

- AC-1: `intake-cli-default-selects-personal-category` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-2: `intake-cli-move-preserves-original-item` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-3: `bun qa/runner/cli.ts run --target main --only <id>` runs each journey locally and writes its verdict.

## Edge cases

- When the environment cannot run a suite, the suite exits 77 and the runner reports the journey as `blocked`, not as `failed`.

## Out of scope

- Product fixes for the defects a journey finds; they follow as separate issues labelled `found-by-qa`.

## Open questions

- None.
