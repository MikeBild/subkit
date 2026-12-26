# QA-14487: Automate 4 mcp journeys

## Summary

Turn 4 specified mcp journeys into automated journeys that the nightly runner executes. Each journey already has its acceptance criteria in `qa/journeys/mcp/<journey>.md`.

## User stories

- As a SubKit maintainer I want the mcp journeys below to run every night, so that a regression on that surface opens a found-by-qa issue with evidence.

## Journeys

### 1. `mcp-connector-picker-keeps-category-with-summary`

- Who: Workspace member
- Given: Synthetic local workspace with two independent member identities.
- When: Exercise the documented MCP operation and independently reopen the result.
- Read back through: MCP
- Then:
  - Connector picker entries label the category without replacing the integration’s saved summary.

### 2. `mcp-connector-picker-reflects-display-name-change`

- Who: Workspace member
- Given: Synthetic local workspace with two independent member identities.
- When: Exercise the documented MCP operation and independently reopen the result.
- Read back through: MCP
- Then:
  - Changing an integration display name updates its MCP picker title at the same URI.

### 3. `mcp-connector-template-resolves-inventory-uri`

- Who: Workspace member
- Given: Synthetic local workspace with two independent member identities.
- When: Exercise the documented MCP operation and independently reopen the result.
- Read back through: MCP
- Then:
  - The advertised Connector template resolves a saved integration and exposes its existing identifier.

### 4. `mcp-connector-unknown-category-returns-empty-inventory`

- Who: Workspace member
- Given: Synthetic connectors and two isolated workspace identities.
- When: Read the synthetic workspace through MCP and verify confirmation metrics and connector lists independently through Engine HTTP.
- Read back through: MCP and Engine HTTP
- Then:
  - An empty category returns no connectors and a populated control category still returns its connector.

## Rules

- Add or extend a harness under `qa/` and register it in `qa/journeys/catalog.json`: set the journey's `status` to `automated`, its `suite` to the suite name and list the id in that suite's `cases`.
- A suite follows the journey contract in `qa/runner/README.md`: it starts SubKit from `qa/coverage/release-pin.json`, isolates its Compose project, writes a receipt with one verdict per journey and tears everything down.
- Expected behaviour comes from the criteria above and the SubKit documentation, never from the current implementation.
- When SubKit violates a criterion, keep the journey, set `status` to `known-failing` and describe the defect in `reason`. Never weaken a criterion to make a journey pass.
- Regenerate `qa/journeys/**/*.md` with `bun qa/runner/cli.ts specs` and keep `bun test qa/runner` green.
- Write every new or changed journey text in English.
- Do not change product code under `apps/`, `packages/` or `scripts/`.

## Acceptance criteria

- AC-1: `mcp-connector-picker-keeps-category-with-summary` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-2: `mcp-connector-picker-reflects-display-name-change` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-3: `mcp-connector-template-resolves-inventory-uri` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-4: `mcp-connector-unknown-category-returns-empty-inventory` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-5: `bun qa/runner/cli.ts run --target main --only <id>` runs each journey locally and writes its verdict.

## Edge cases

- When the environment cannot run a suite, the suite exits 77 and the runner reports the journey as `blocked`, not as `failed`.

## Out of scope

- Product fixes for the defects a journey finds; they follow as separate issues labelled `found-by-qa`.

## Open questions

- None.
