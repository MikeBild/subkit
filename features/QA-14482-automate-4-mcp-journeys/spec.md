# QA-14482: Automate 4 mcp journeys

## Summary

Turn 4 specified mcp journeys into automated journeys that the nightly runner executes. Each journey already has its acceptance criteria in `qa/journeys/mcp/<journey>.md`.

## User stories

- As a SubKit maintainer I want the mcp journeys below to run every night, so that a regression on that surface opens a found-by-qa issue with evidence.

## Journeys

### 1. `mcp-app-sign-in-provider-readback-by-product`

- Who: Workspace app administrator
- Given: Managed Cloud with a signed Engine, synthetic app configurations and independent HTTP administrator.
- When: Read only the sign-in provider assigned to the chosen app.
- Read back through: MCP with independent HTTP readback
- Then:
  - Read only the sign-in provider assigned to the chosen app.

### 2. `mcp-app-workflow-catalog-retains-assistant-marker`

- Who: Workspace app administrator
- Given: Managed Cloud with a signed Engine, synthetic app configurations and independent HTTP administrator.
- When: Find the configured assistant among app workflows without including the neighboring app.
- Read back through: MCP with independent HTTP readback
- Then:
  - Find the configured assistant among app workflows without including the neighboring app.

### 3. `mcp-connector-empty-config-has-no-config-placeholders`

- Who: Workspace member
- Given: Synthetic connectors and two isolated workspace identities.
- When: Read the synthetic workspace through MCP and verify confirmation metrics and connector lists independently through Engine HTTP.
- Read back through: MCP and Engine HTTP
- Then:
  - An unconfigured connector has no config tokens, while a configured control lists its timeout token.

### 4. `mcp-connector-picker-forgets-deleted-destination`

- Who: Workspace member
- Given: Synthetic local workspace with two independent member identities.
- When: Exercise the documented MCP operation and independently reopen the result.
- Read back through: MCP
- Then:
  - A removed integration stops appearing in the resource picker while its sibling remains discoverable.

## Rules

- Add or extend a harness under `qa/` and register it in `qa/journeys/catalog.json`: set the journey's `status` to `automated`, its `suite` to the suite name and list the id in that suite's `cases`.
- A suite follows the journey contract in `qa/runner/README.md`: it starts SubKit from `qa/coverage/release-pin.json`, isolates its Compose project, writes a receipt with one verdict per journey and tears everything down.
- Expected behaviour comes from the criteria above and the SubKit documentation, never from the current implementation.
- When SubKit violates a criterion, keep the journey, set `status` to `known-failing` and describe the defect in `reason`. Never weaken a criterion to make a journey pass.
- Regenerate `qa/journeys/**/*.md` with `bun qa/runner/cli.ts specs` and keep `bun test qa/runner` green.
- Write every new or changed journey text in English.
- Do not change product code under `apps/`, `packages/` or `scripts/`.

## Acceptance criteria

- AC-1: `mcp-app-sign-in-provider-readback-by-product` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-2: `mcp-app-workflow-catalog-retains-assistant-marker` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-3: `mcp-connector-empty-config-has-no-config-placeholders` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-4: `mcp-connector-picker-forgets-deleted-destination` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-5: `bun qa/runner/cli.ts run --target main --only <id>` runs each journey locally and writes its verdict.

## Edge cases

- When the environment cannot run a suite, the suite exits 77 and the runner reports the journey as `blocked`, not as `failed`.

## Out of scope

- Product fixes for the defects a journey finds; they follow as separate issues labelled `found-by-qa`.

## Open questions

- None.
