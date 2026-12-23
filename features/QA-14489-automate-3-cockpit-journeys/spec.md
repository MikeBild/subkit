# QA-14489: Automate 3 cockpit journeys

## Summary

Turn 3 specified cockpit journeys into automated journeys that the nightly runner executes. Each journey already has its acceptance criteria in `qa/journeys/cockpit/<journey>.md`.

## User stories

- As a SubKit maintainer I want the cockpit journeys below to run every night, so that a regression on that surface opens a found-by-qa issue with evidence.

## Journeys

### 1. `approval-owner-invite-and-activate-new-delegate`

- Who: Workspace administrator and invited member
- Given: Managed Cloud, verified signed Engine and Cockpit, bundled mock, disposable invite and members, independent identity and attention readback.
- When: Prepare an unknown teammate’s invitation in Setup, reopen after CLI join and retry the consumed link.
- Read back through: Signed Cockpit Chromium, Linux CLI and HTTP
- Then:
  - An unused invitation keeps the same pending decision with the administrator. Joining as Member makes that person eligible and routes the original item without resaving the preference.

### 2. `auditor-reopen-filtered-event-across-timezones`

- Who: Audit member
- Given: A normal UI link without an artificially overlong action list; no statement about whether the setting recorded as the event is activated.
- When: Select decisions and a time range, open an event and load the URL in fresh sessions in UTC and in Tokyo.
- Read back through: Cockpit and HTTP
- Then:
  - The time window, the decision filter and the selected event are preserved. The local display changes without changing the UTC boundaries.

### 3. `branding-discard-unpublished-unicode-preview`

- Who: Workspace branding administrator
- Given: Managed Cloud, signed Engine, isolated Compose project and synthetic workspace.
- When: Edit the subtitle locally, compare branding during the draft, reload the editor and read the saved branding again.
- Read back through: Cockpit and separate authenticated HTTP readback
- Then:
  - The Unicode subtitle is rendered in the local preview and abandoning it leaves the saved revision and subtitle unchanged.

## Rules

- Add or extend a harness under `qa/` and register it in `qa/journeys/catalog.json`: set the journey's `status` to `automated`, its `suite` to the suite name and list the id in that suite's `cases`.
- A suite follows the journey contract in `qa/runner/README.md`: it starts SubKit from `qa/coverage/release-pin.json`, isolates its Compose project, writes a receipt with one verdict per journey and tears everything down.
- Expected behaviour comes from the criteria above and the SubKit documentation, never from the current implementation.
- When SubKit violates a criterion, keep the journey, set `status` to `known-failing` and describe the defect in `reason`. Never weaken a criterion to make a journey pass.
- Regenerate `qa/journeys/**/*.md` with `bun qa/runner/cli.ts specs` and keep `bun test qa/runner` green.
- Write every new or changed journey text in English.
- Do not change product code under `apps/`, `packages/` or `scripts/`.

## Acceptance criteria

- AC-1: `approval-owner-invite-and-activate-new-delegate` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-2: `auditor-reopen-filtered-event-across-timezones` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-3: `branding-discard-unpublished-unicode-preview` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-4: `bun qa/runner/cli.ts run --target main --only <id>` runs each journey locally and writes its verdict.

## Edge cases

- When the environment cannot run a suite, the suite exits 77 and the runner reports the journey as `blocked`, not as `failed`.

## Out of scope

- Product fixes for the defects a journey finds; they follow as separate issues labelled `found-by-qa`.

## Open questions

- None.
