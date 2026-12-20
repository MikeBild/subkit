# QA-14475: Automate 3 cockpit journeys

## Summary

Turn 3 specified cockpit journeys into automated journeys that the nightly runner executes. Each journey already has its acceptance criteria in `qa/journeys/cockpit/<journey>.md`.

## User stories

- As a SubKit maintainer I want the cockpit journeys below to run every night, so that a regression on that surface opens a found-by-qa issue with evidence.

## Journeys

### 1. `agent-briefing-two-repositories-retain-independent-domain-scope`

- Who: Developer with two repositories
- Given: Signed CLI, HTTP MCP and a human confirmation in the cockpit. The proposal is prepared through the Intake API; the native agent surface and model generation are outside the experiment.
- When: Use the configured profile in two repositories, confirm the intake handover in the cockpit and extend inventory with supply.
- Read back through: Cockpit and an independent HTTP read-back
- Then:
  - Before confirmation the draft stays invisible. After confirmation inventory finds the confirmed source and keeps it after the extension. Research stays separate.

### 2. `anonymous-feedback-retry-after-lost-acceptance`

- Who: Anonymous reporter and support operator
- Given: Signed cloud Linux Engine, two isolated stacks, real Chromium sessions and a synthetic contact/PNG. The JSON client discards only its first acceptance response; no claim is made about retries in the HTML form.
- When: Discard the first server response on the client, send the same request again, submit a second report with a new ID.
- Read back through: Cockpit and HTTP
- Then:
  - A repeated documented JSON POST with the same client_request_id returns the stored report. A new ID creates a separate entry.

### 3. `api-caller-sees-product-health-turn-false-when-authority-is-consumed`

- Who: API caller in a configured product
- Given: Managed Cloud, signed Linux Engine, two synthetic OIDC users and independent HTTP provider.
- When: Check product health before approval. Approve one run, start and reopen the result, then check health through two callers. Approve one more run and repeat through the second caller.
- Read back through: Public product health and executions HTTP API, approval through a cockpit session, independent synthetic HTTP provider
- Then:
  - The product health endpoint is unhealthy without a live execution authority, healthy while approval is usable, unhealthy when its final run consumes it, and healthy again after a new approval.

## Rules

- Add or extend a harness under `qa/` and register it in `qa/journeys/catalog.json`: set the journey's `status` to `automated`, its `suite` to the suite name and list the id in that suite's `cases`.
- A suite follows the journey contract in `qa/runner/README.md`: it starts SubKit from `qa/coverage/release-pin.json`, isolates its Compose project, writes a receipt with one verdict per journey and tears everything down.
- Expected behaviour comes from the criteria above and the SubKit documentation, never from the current implementation.
- When SubKit violates a criterion, keep the journey, set `status` to `known-failing` and describe the defect in `reason`. Never weaken a criterion to make a journey pass.
- Regenerate `qa/journeys/**/*.md` with `bun qa/runner/cli.ts specs` and keep `bun test qa/runner` green.
- Write every new or changed journey text in English.
- Do not change product code under `apps/`, `packages/` or `scripts/`.

## Acceptance criteria

- AC-1: `agent-briefing-two-repositories-retain-independent-domain-scope` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-2: `anonymous-feedback-retry-after-lost-acceptance` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-3: `api-caller-sees-product-health-turn-false-when-authority-is-consumed` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-4: `bun qa/runner/cli.ts run --target main --only <id>` runs each journey locally and writes its verdict.

## Edge cases

- When the environment cannot run a suite, the suite exits 77 and the runner reports the journey as `blocked`, not as `failed`.

## Out of scope

- Product fixes for the defects a journey finds; they follow as separate issues labelled `found-by-qa`.

## Open questions

- None.
