# QA-14497: Automate 3 cli journeys

## Summary

Turn 3 specified cli journeys into automated journeys that the nightly runner executes. Each journey already has its acceptance criteria in `qa/journeys/cli/<journey>.md`.

## User stories

- As a SubKit maintainer I want the cli journeys below to run every night, so that a regression on that surface opens a found-by-qa issue with evidence.

## Journeys

### 1. `cli-reserve-fixed-workflow-id-for-admin`

- Who: Application onboarding administrator
- Given: Signed v12.1.6 Linux CLI and Engine with isolated signed Compose services and synthetic data.
- When: Try to create a fixed workflow UUID as a member. Read the UUID and slug independently, create a normal workflow as the member, then reserve the exact UUID as an administrator.
- Read back through: Signed Linux CLI and separate authenticated HTTP readback
- Then:
  - A member can create an ordinary workflow but receives 403 forbidden for a chosen ID. The rejected ID and slug remain unused. An administrator can then create exactly that ID.

### 2. `cli-result-download-list-distinguishes-uploaded-input`

- Who: Workspace member retrieving a generated workflow file
- Given: A disposable SubKit installation built from the subject under test
- When: Distinguish the generated workflow result file from the uploaded input attachment through the CLI
- Read back through: CLI
- Then:
  - Through the CLI, the generated workflow result file can be distinguished from the uploaded input attachment

### 3. `cli-retain-last-complete-local-copy-during-interrupted-download`

- Who: CLI operator refreshing an approved local export
- Given: A disposable SubKit installation built from the subject under test
- When: Preserve the last complete local export when refreshing it over an interrupted connection
- Read back through: CLI
- Then:
  - Preserve the last complete local export when refreshing it over an interrupted connection

## Rules

- Add or extend a harness under `qa/` and register it in `qa/journeys/catalog.json`: set the journey's `status` to `automated`, its `suite` to the suite name and list the id in that suite's `cases`.
- A suite follows the journey contract in `qa/runner/README.md`: it starts SubKit from `qa/coverage/release-pin.json`, isolates its Compose project, writes a receipt with one verdict per journey and tears everything down.
- Expected behaviour comes from the criteria above and the SubKit documentation, never from the current implementation.
- When SubKit violates a criterion, keep the journey, set `status` to `known-failing` and describe the defect in `reason`. Never weaken a criterion to make a journey pass.
- Regenerate `qa/journeys/**/*.md` with `bun qa/runner/cli.ts specs` and keep `bun test qa/runner` green.
- Write every new or changed journey text in English.
- Do not change product code under `apps/`, `packages/` or `scripts/`.

## Acceptance criteria

- AC-1: `cli-reserve-fixed-workflow-id-for-admin` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-2: `cli-result-download-list-distinguishes-uploaded-input` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-3: `cli-retain-last-complete-local-copy-during-interrupted-download` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-4: `bun qa/runner/cli.ts run --target main --only <id>` runs each journey locally and writes its verdict.

## Edge cases

- When the environment cannot run a suite, the suite exits 77 and the runner reports the journey as `blocked`, not as `failed`.

## Out of scope

- Product fixes for the defects a journey finds; they follow as separate issues labelled `found-by-qa`.

## Open questions

- None.
