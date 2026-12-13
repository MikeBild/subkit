# QA-6: Automate 1 mcp journeys

## Summary

Turn 1 specified mcp journeys into automated journeys that the nightly runner executes. Each journey already has its acceptance criteria in `qa/journeys/mcp/<journey>.md`.

## User stories

- As a workspace member, I want two people editing different fields of the same connector at the same time to keep both changes, so one edit never silently overwrites the other.
- As a QA maintainer, I want the nightly runner and a targeted local run to verify both edits through MCP and an independent Engine HTTP readback, so a misleading MCP response cannot hide a lost update.

## Journeys

### 1. `integration-connector-disjoint-concurrent-edits-survive`

- Who: Workspace member
- Given: Synthetic connectors and two isolated workspace identities.
- When: Two identities concurrently send partial edits to one synthetic connector, one changing only its name and one changing only its description. Then read the connector back through MCP and independently through Engine HTTP.
- Read back through: MCP and Engine HTTP
- Then:
  - Concurrent partial edits to name and description both persist across HTTP and MCP.

## Edge cases

- One of the two edits is rejected with a version conflict: the journey reports `failed` with the observed response. A partial edit to a different field must not conflict.
- MCP and HTTP disagree about the stored name or description: the journey reports `failed` and records both readbacks.
- Either edit changes a field it did not send (for example, it resets the other field): the journey reports `failed`.

## Out of scope

- Confirmation metrics and connector-list checks. They are named in the journey's current catalog text but are not part of this journey's criterion, and the catalog text is aligned to the concurrent edits above.
- Concurrent edits to the same field.
- Product changes under `apps/`, `packages/` or `scripts/`.

## Rules

- Add or extend a harness under `qa/` and register it in `qa/journeys/catalog.json`: set the journey's `status` to `automated`, its `suite` to the suite name and list the id in that suite's `cases`.
- A suite follows the journey contract in `qa/runner/README.md`: it starts SubKit from `qa/coverage/release-pin.json`, isolates its Compose project, writes a receipt with one verdict per journey and tears everything down.
- Expected behaviour comes from the criteria above and the SubKit documentation, never from the current implementation.
- When SubKit violates a criterion, keep the journey, set `status` to `known-failing` and describe the defect in `reason`. Never weaken a criterion to make a journey pass.
- Regenerate `qa/journeys/**/*.md` with `bun qa/runner/cli.ts specs` and keep `bun test qa/runner` green.
- Write every new or changed journey text in English.
- Do not change product code under `apps/`, `packages/` or `scripts/`.

## Acceptance criteria

- AC-1: `integration-connector-disjoint-concurrent-edits-survive` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-2: `bun qa/runner/cli.ts run --target main --only <id>` runs each journey locally and writes its verdict.
