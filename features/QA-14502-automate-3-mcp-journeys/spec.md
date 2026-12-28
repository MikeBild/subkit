# QA-14502: Automate 3 mcp journeys

## Summary

Turn 3 specified mcp journeys into automated journeys that the nightly runner executes. Each journey already has its acceptance criteria in `qa/journeys/mcp/<journey>.md`.

## User stories

- As a SubKit maintainer I want the mcp journeys below to run every night, so that a regression on that surface opens a found-by-qa issue with evidence.

## Journeys

### 1. `persona-cli-mcp-reader`

- Who: Operator handing off a completed execution to an MCP client
- Given: Isolated synthetic release workspace. The setup supplies an existing draft or execution; the user's lookup is performed through public product interfaces.
- When: Read a known execution in the CLI; initialize an MCP session, discover get_execution and read that execution through the client.
- Read back through: Released CLI and MCP over HTTP
- Then:
  - Both surfaces identify the same successful execution. Neither client returns a different execution or workflow.

### 2. `usage-reconcile-effective-cache-savings-across-mcp-http-cli`

- Who: Workspace Usage operator
- Given: Isolated managed Linux, synthetic persisted ledger, signed release assets.
- When: Use a priced cached call and an equal uncached control to compare outlay and savings across surfaces.
- Read back through: Signed Engine HTTP and CLI and HTTP MCP
- Then:
  - A 50,000-token cache read at 2 USD instead of 10 USD per million saves 0.40 USD. The uncached control saves zero. Formula, HTTP, MCP and CLI agree.

### 3. `chat-first-19-standalone-promote-outside-an-approval-asks`

- Who: Workspace owner on a fresh SubKit with the mock LLM
- Given: A public connector in test, no open final-run card, an MCP client with a personal key.
- When: Call promote_connector over MCP, then confirm the request in the Cockpit.
- Read back through: MCP, Cockpit and independent HTTP readback
- Then:
  - The MCP response says that a confirmation is required and contains an approval link
  - Before the confirmation the connector exists only in test
  - After one confirmation in the Cockpit the connector exists in production, and the audit records the person who confirmed

## Rules

- Add or extend a harness under `qa/` and register it in `qa/journeys/catalog.json`: set the journey's `status` to `automated`, its `suite` to the suite name and list the id in that suite's `cases`.
- A suite follows the journey contract in `qa/runner/README.md`: it starts SubKit from `qa/coverage/release-pin.json`, isolates its Compose project, writes a receipt with one verdict per journey and tears everything down.
- Expected behaviour comes from the criteria above and the SubKit documentation, never from the current implementation.
- When SubKit violates a criterion, keep the journey, set `status` to `known-failing` and describe the defect in `reason`. Never weaken a criterion to make a journey pass.
- Regenerate `qa/journeys/**/*.md` with `bun qa/runner/cli.ts specs` and keep `bun test qa/runner` green.
- Write every new or changed journey text in English.
- Do not change product code under `apps/`, `packages/` or `scripts/`.

## Acceptance criteria

- AC-1: `persona-cli-mcp-reader` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-2: `usage-reconcile-effective-cache-savings-across-mcp-http-cli` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-3: `chat-first-19-standalone-promote-outside-an-approval-asks` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-4: `bun qa/runner/cli.ts run --target main --only <id>` runs each journey locally and writes its verdict.

## Edge cases

- When the environment cannot run a suite, the suite exits 77 and the runner reports the journey as `blocked`, not as `failed`.

## Out of scope

- Product fixes for the defects a journey finds; they follow as separate issues labelled `found-by-qa`.

## Open questions

- None.
