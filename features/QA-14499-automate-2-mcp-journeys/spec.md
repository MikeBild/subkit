# QA-14499: Automate 2 mcp journeys

## Summary

Turn 2 specified mcp journeys into automated journeys that the nightly runner executes. Each journey already has its acceptance criteria in `qa/journeys/mcp/<journey>.md`.

## User stories

- As a SubKit maintainer I want the mcp journeys below to run every night, so that a regression on that surface opens a found-by-qa issue with evidence.

## Journeys

### 1. `mcp-operator-invoke-and-verify-execution`

- Who: MCP operator
- Given: Synthetic user-owned credential and isolated tenant with the documented admin-mode override. Default product-mode discovery does not expose the same tools.
- When: Invoke the published synthetic transform via MCP. Discover exactly one new execution and independently confirm matching execution and workflow IDs and succeeded state over MCP and HTTP.
- Read back through: Released MCP and public HTTP
- Then:
  - One MCP call creates exactly one successful execution of the selected workflow. MCP and HTTP return the same execution and workflow IDs.

### 2. `mcp-operator-verify-pending-knowledge-change`

- Who: MCP operator
- Given: Synthetic user-owned credential and isolated tenant with the documented admin-mode override. Default product-mode discovery does not expose the same tools.
- When: Request a rename through MCP, observe the confirmation envelope and read the unchanged name independently over HTTP. Completion and approval were outside the scope.
- Read back through: Released MCP and public HTTP
- Then:
  - The rename requests a confirmation. While the confirmation is pending, an independent HTTP read under the same source ID returns the previous name.

## Rules

- Add or extend a harness under `qa/` and register it in `qa/journeys/catalog.json`: set the journey's `status` to `automated`, its `suite` to the suite name and list the id in that suite's `cases`.
- A suite follows the journey contract in `qa/runner/README.md`: it starts SubKit from `qa/coverage/release-pin.json`, isolates its Compose project, writes a receipt with one verdict per journey and tears everything down.
- Expected behaviour comes from the criteria above and the SubKit documentation, never from the current implementation.
- When SubKit violates a criterion, keep the journey, set `status` to `known-failing` and describe the defect in `reason`. Never weaken a criterion to make a journey pass.
- Regenerate `qa/journeys/**/*.md` with `bun qa/runner/cli.ts specs` and keep `bun test qa/runner` green.
- Write every new or changed journey text in English.
- Do not change product code under `apps/`, `packages/` or `scripts/`.

## Acceptance criteria

- AC-1: `mcp-operator-invoke-and-verify-execution` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-2: `mcp-operator-verify-pending-knowledge-change` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-3: `bun qa/runner/cli.ts run --target main --only <id>` runs each journey locally and writes its verdict.

## Edge cases

- When the environment cannot run a suite, the suite exits 77 and the runner reports the journey as `blocked`, not as `failed`.

## Out of scope

- Product fixes for the defects a journey finds; they follow as separate issues labelled `found-by-qa`.

## Open questions

- None.
