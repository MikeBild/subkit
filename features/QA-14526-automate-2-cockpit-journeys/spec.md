# QA-14526: Automate 2 cockpit journeys

## Summary

Turn 2 specified cockpit journeys into automated journeys that the nightly runner executes. Each journey already has its acceptance criteria in `qa/journeys/cockpit/<journey>.md`.

## User stories

- As a SubKit maintainer I want the cockpit journeys below to run every night, so that a regression on that surface opens a found-by-qa issue with evidence.

## Journeys

### 1. `cli-stale-branding-logo-revision-preserves-local-copy`

- Who: Workspace asset operator
- Given: Signatures and Linux binary checksums verified. Isolated signed Engine, Compose storage, synthetic credentials and independent loopback HTTP.
- When: Export the initial branding logo, publish a new revision, retry the obsolete revision against the existing destination, and compare the recovered current file with an independent HTTP download.
- Read back through: Signed Linux CLI, independent member HTTP download and Cockpit logo display
- Then:
  - An explicitly obsolete logo revision yields HTTP 404, preserving the existing destination. The current revision returns the same normalized PNG in an independent authenticated HTTP read and CLI export.

### 2. `cockpit-activate-and-reopen-setting`

- Who: Workspace administrator
- Given: Synthetic workspace on signed release binary with embedded Cockpit, Chromium, isolated services.
- When: Change the setting, activate its settings revision and reload Cockpit.
- Read back through: Released Cockpit browser UI and public HTTP readback
- Then:
  - After the changed revision is activated, the Engine reports the value true for llm.context_1m. After a reload, the Cockpit shows the same value.

## Rules

- Add or extend a harness under `qa/` and register it in `qa/journeys/catalog.json`: set the journey's `status` to `automated`, its `suite` to the suite name and list the id in that suite's `cases`.
- A suite follows the journey contract in `qa/runner/README.md`: it starts SubKit from `qa/coverage/release-pin.json`, isolates its Compose project, writes a receipt with one verdict per journey and tears everything down.
- Expected behaviour comes from the criteria above and the SubKit documentation, never from the current implementation.
- When SubKit violates a criterion, keep the journey, set `status` to `known-failing` and describe the defect in `reason`. Never weaken a criterion to make a journey pass.
- Regenerate `qa/journeys/**/*.md` with `bun qa/runner/cli.ts specs` and keep `bun test qa/runner` green.
- Write every new or changed journey text in English.
- Do not change product code under `apps/`, `packages/` or `scripts/`.

## Acceptance criteria

- AC-1: `cli-stale-branding-logo-revision-preserves-local-copy` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-2: `cockpit-activate-and-reopen-setting` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-3: `bun qa/runner/cli.ts run --target main --only <id>` runs each journey locally and writes its verdict.

## Edge cases

- When the environment cannot run a suite, the suite exits 77 and the runner reports the journey as `blocked`, not as `failed`.

## Out of scope

- Product fixes for the defects a journey finds; they follow as separate issues labelled `found-by-qa`.

## Open questions

- None.
