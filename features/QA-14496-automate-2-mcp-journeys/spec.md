# QA-14496: Automate 2 mcp journeys

## Summary

Turn 2 specified mcp journeys into automated journeys that the nightly runner executes. Each journey already has its acceptance criteria in `qa/journeys/mcp/<journey>.md`.

## User stories

- As a SubKit maintainer I want the mcp journeys below to run every night, so that a regression on that surface opens a found-by-qa issue with evidence.

## Journeys

### 1. `mcp-integration-audit-finds-http-edit-by-trace`

- Who: Workspace administrator
- Given: Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.
- When: Use MCP and independently reopen the integration through Engine HTTP.
- Read back through: MCP
- Then:
  - The recorded trace of a subscription edit selects that exact event in MCP, with independent HTTP agreement.

### 2. `mcp-integration-audit-isolates-subscription-resource`

- Who: Workspace administrator
- Given: Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.
- When: Use MCP and independently reopen the integration through Engine HTTP.
- Read back through: MCP
- Then:
  - Selecting one subscription resource returns its creation and edit but excludes the other subscription.

## Rules

- Add or extend a harness under `qa/` and register it in `qa/journeys/catalog.json`: set the journey's `status` to `automated`, its `suite` to the suite name and list the id in that suite's `cases`.
- A suite follows the journey contract in `qa/runner/README.md`: it starts SubKit from `qa/coverage/release-pin.json`, isolates its Compose project, writes a receipt with one verdict per journey and tears everything down.
- Expected behaviour comes from the criteria above and the SubKit documentation, never from the current implementation.
- When SubKit violates a criterion, keep the journey, set `status` to `known-failing` and describe the defect in `reason`. Never weaken a criterion to make a journey pass.
- Regenerate `qa/journeys/**/*.md` with `bun qa/runner/cli.ts specs` and keep `bun test qa/runner` green.
- Write every new or changed journey text in English.
- Do not change product code under `apps/`, `packages/` or `scripts/`.

## Acceptance criteria

- AC-1: `mcp-integration-audit-finds-http-edit-by-trace` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-2: `mcp-integration-audit-isolates-subscription-resource` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-3: `bun qa/runner/cli.ts run --target main --only <id>` runs each journey locally and writes its verdict.

## Edge cases

- When the environment cannot run a suite, the suite exits 77 and the runner reports the journey as `blocked`, not as `failed`.

## Out of scope

- Product fixes for the defects a journey finds; they follow as separate issues labelled `found-by-qa`.

## Open questions

- None.
