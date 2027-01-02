# UI-29: Automate 4 cli journeys

## Summary

Turn 4 specified cli journeys into automated journeys that the nightly runner executes. Each journey already has its acceptance criteria in `qa/journeys/cli/<journey>.md`.

## User stories

- As a SubKit maintainer I want the cli journeys below to run every night, so that a regression on that surface opens a found-by-qa issue with evidence.

## Journeys

### 1. `operator-maintenance-stop-finishes-gracefully-and-reopens-result`

- Who: Local Engine operator
- Given: Managed Cloud Linux with signed Engine and CLI, disposable local-workspace launcher and PostgreSQL, synthetic stock-count bytes and authenticated loopback traffic. Independent Engine output and HTTP controls.
- When: Send SIGTERM to the released Engine, wait for its own exit, start it again and download the same file.
- Read back through: Launcher process and signed CLI
- Then:
  - SIGTERM gives a normal shutdown exit and the original uploaded file can be reopened after the next healthy start.

### 2. `operator-persist-upload-in-configured-filesystem-root`

- Who: Local Engine operator
- Given: Managed Cloud Linux, signed Linux Engine and CLI, isolated PostgreSQL, documented local workspace Engine storage, synthetic stock-count data and loopback HTTP only.
- When: Start the Engine in local workspace mode with a dedicated filesystem root, upload a synthetic file, restart the Engine, read metadata and download the same file.
- Read back through: Signed CLI, public HTTP and filesystem readback
- Then:
  - The file identity and bytes survive the restart and its original content is under the configured root.

### 3. `operator-recover-startup-from-missing-storage-parent`

- Who: Local Engine operator
- Given: Managed Cloud Linux with signed Engine and CLI, disposable local-workspace launcher and PostgreSQL, synthetic stock-count bytes and authenticated loopback traffic. Independent Engine output and HTTP controls.
- When: Try to start with a nonexistent storage parent, read the diagnostic, restore the original configured root and relaunch.
- Read back through: Launcher process, HTTP and signed CLI
- Then:
  - A missing filesystem parent prevents startup with a useful remedy. Correct configuration restores readiness and the same existing file.

### 4. `operator-refuse-activation-of-superseded-runtime-candidate`

- Who: Engine operator
- Given: Managed Cloud Linux. Signed Engine and CLI, isolated PostgreSQL and local workspace, separate synthetic operator identities. Chromium reopened HTTP responses.
- When: Save two sequential candidates, try activating the older one, read the active revision through the other identity and then activate the newest.
- Read back through: Public HTTP and signed Linux CLI
- Then:
  - Activating the superseded revision returns HTTP 409 with no change to the active revision. The latest revision can still be activated.

## Rules

- Add or extend a harness under `qa/` and register it in `qa/journeys/catalog.json`: set the journey's `status` to `automated`, its `suite` to the suite name and list the id in that suite's `cases`.
- A suite follows the journey contract in `qa/runner/README.md`: it starts SubKit from `qa/coverage/release-pin.json`, isolates its Compose project, writes a receipt with one verdict per journey and tears everything down.
- Expected behaviour comes from the criteria above and the SubKit documentation, never from the current implementation.
- When SubKit violates a criterion, keep the journey, set `status` to `known-failing` and describe the defect in `reason`. Never weaken a criterion to make a journey pass.
- Regenerate `qa/journeys/**/*.md` with `bun qa/runner/cli.ts specs` and keep `bun test qa/runner` green.
- Write every new or changed journey text in English.
- Do not change product code under `apps/`, `packages/` or `scripts/`.

## Acceptance criteria

- AC-1: `operator-maintenance-stop-finishes-gracefully-and-reopens-result` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-2: `operator-persist-upload-in-configured-filesystem-root` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-3: `operator-recover-startup-from-missing-storage-parent` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-4: `operator-refuse-activation-of-superseded-runtime-candidate` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-5: `bun qa/runner/cli.ts run --target main --only <id>` runs each journey locally and writes its verdict.

## Edge cases

- When the environment cannot run a suite, the suite exits 77 and the runner reports the journey as `blocked`, not as `failed`.

## Out of scope

- Product fixes for the defects a journey finds; they follow as separate issues labelled `found-by-qa`.

## Open questions

- None.
