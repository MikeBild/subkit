# QA-14473: Automate 4 mcp journeys

## Summary

Turn 4 specified mcp journeys into automated journeys that the nightly runner executes. Each journey already has its acceptance criteria in `qa/journeys/mcp/<journey>.md`.

## User stories

- As a SubKit maintainer I want the mcp journeys below to run every night, so that a regression on that surface opens a found-by-qa issue with evidence.

## Journeys

### 1. `integration-disabled-connectors-excluded-from-unhealthy-inventory`

- Who: Workspace member
- Given: Synthetic connectors and two isolated workspace identities.
- When: Read the synthetic workspace through MCP and verify confirmation metrics and connector lists independently through Engine HTTP.
- Read back through: MCP and Engine HTTP
- Then:
  - The combined disabled and operational-health filters return an empty list while preserving the connector in inventory.

### 2. `integration-environment-filter-selects-independent-mcp-detail`

- Who: Workspace member
- Given: Synthetic connectors and two isolated workspace identities.
- When: Read the synthetic workspace through MCP and verify confirmation metrics and connector lists independently through Engine HTTP.
- Read back through: MCP and Engine HTTP
- Then:
  - The production filter selects only the production integration, and MCP detail reports the same environment.

### 3. `knowledge-mcp-reader-matches-category-to-http-catalog`

- Who: Knowledge reader
- Given: Isolated signed Engine with synthetic data and independent user readback.
- When: Discover knowledge sources by catalog category using the advertised MCP tool. Compare selected source IDs and descriptions with independent HTTP readback, and confirm an unrelated category stays outside the selection.
- Read back through: MCP and independent HTTP
- Then:
  - Discover knowledge sources by catalog category using the advertised MCP tool. Compare selected source IDs and descriptions with independent HTTP readback, and confirm an unrelated category stays outside the selection.

### 4. `mcp-app-budget-day-follows-assistant-timezone`

- Who: Workspace app administrator
- Given: Managed Cloud with a signed Engine, synthetic app configurations and independent HTTP administrator.
- When: Read the configured assistant budget time zone and next local midnight.
- Read back through: MCP with independent HTTP readback
- Then:
  - Read the configured assistant budget time zone and next local midnight.

## Rules

- Add or extend a harness under `qa/` and register it in `qa/journeys/catalog.json`: set the journey's `status` to `automated`, its `suite` to the suite name and list the id in that suite's `cases`.
- A suite follows the journey contract in `qa/runner/README.md`: it starts SubKit from `qa/coverage/release-pin.json`, isolates its Compose project, writes a receipt with one verdict per journey and tears everything down.
- Expected behaviour comes from the criteria above and the SubKit documentation, never from the current implementation.
- When SubKit violates a criterion, keep the journey, set `status` to `known-failing` and describe the defect in `reason`. Never weaken a criterion to make a journey pass.
- Regenerate `qa/journeys/**/*.md` with `bun qa/runner/cli.ts specs` and keep `bun test qa/runner` green.
- Write every new or changed journey text in English.
- Do not change product code under `apps/`, `packages/` or `scripts/`.

## Acceptance criteria

- AC-1: `integration-disabled-connectors-excluded-from-unhealthy-inventory` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-2: `integration-environment-filter-selects-independent-mcp-detail` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-3: `knowledge-mcp-reader-matches-category-to-http-catalog` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-4: `mcp-app-budget-day-follows-assistant-timezone` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-5: `bun qa/runner/cli.ts run --target main --only <id>` runs each journey locally and writes its verdict.

## Edge cases

- When the environment cannot run a suite, the suite exits 77 and the runner reports the journey as `blocked`, not as `failed`.

## Out of scope

- Product fixes for the defects a journey finds; they follow as separate issues labelled `found-by-qa`.

## Open questions

- None.
