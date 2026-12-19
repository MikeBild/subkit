# QA-14474: Automate 3 http journeys

## Summary

Turn 3 specified http journeys into automated journeys that the nightly runner executes. Each journey already has its acceptance criteria in `qa/journeys/http/<journey>.md`.

## User stories

- As a SubKit maintainer I want the http journeys below to run every night, so that a regression on that surface opens a found-by-qa issue with evidence.

## Journeys

### 1. `appointment-select-later-dst-fold`

- Who: Financial auditor and appointment operator
- Given: Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.
- When: Enter New York 01:30 on the autumn daylight-saving change, first without choosing an instance, then confirm the later instance and check the recipient view.
- Read back through: Approved workflow and independent result readback
- Then:
  - The ambiguous time produces no result without a choice. The later instance stays at 01:30 with UTC−05:00 and is rendered correctly for Phoenix.

### 2. `auditor-distinguishes-failed-and-successful-execution-completions`

- Who: Workspace auditor
- Given: Signed v12.1.6 Engine on Managed Cloud Linux, synthetic fixtures, independent readback, verified teardown.
- When: Select actual failed workflow completions in audit while excluding a successful control and reopen the independent execution outcomes.
- Read back through: Published HTTP audit filters and independent HTTP execution detail
- Then:
  - The error audit filter selects the failed completion and excludes the successful control, and independent run details retain both terminal verdicts.

### 3. `auditor-finds-renamed-task-by-historical-unicode-name`

- Who: Workspace auditor
- Given: Signed v12.1.6 Engine, separate synthetic administrators, isolated PostgreSQL and object storage, verified teardown.
- When: Rename a synthetic task and search the audit records as a separate administrator.
- Read back through: Published HTTP audit search and entry detail
- Then:
  - A search for the recorded former name, containing Unicode, a percent sign and an underscore, still finds exactly the same task.

## Rules

- Add or extend a harness under `qa/` and register it in `qa/journeys/catalog.json`: set the journey's `status` to `automated`, its `suite` to the suite name and list the id in that suite's `cases`.
- A suite follows the journey contract in `qa/runner/README.md`: it starts SubKit from `qa/coverage/release-pin.json`, isolates its Compose project, writes a receipt with one verdict per journey and tears everything down.
- Expected behaviour comes from the criteria above and the SubKit documentation, never from the current implementation.
- When SubKit violates a criterion, keep the journey, set `status` to `known-failing` and describe the defect in `reason`. Never weaken a criterion to make a journey pass.
- Regenerate `qa/journeys/**/*.md` with `bun qa/runner/cli.ts specs` and keep `bun test qa/runner` green.
- Write every new or changed journey text in English.
- Do not change product code under `apps/`, `packages/` or `scripts/`.

## Acceptance criteria

- AC-1: `appointment-select-later-dst-fold` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-2: `auditor-distinguishes-failed-and-successful-execution-completions` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-3: `auditor-finds-renamed-task-by-historical-unicode-name` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-4: `bun qa/runner/cli.ts run --target main --only <id>` runs each journey locally and writes its verdict.

## Edge cases

- When the environment cannot run a suite, the suite exits 77 and the runner reports the journey as `blocked`, not as `failed`.

## Out of scope

- Product fixes for the defects a journey finds; they follow as separate issues labelled `found-by-qa`.

## Open questions

- None.
