# QA-14520: Automate 4 cli journeys

## Summary

Turn 4 specified cli journeys into automated journeys that the nightly runner executes. Each journey already has its acceptance criteria in `qa/journeys/cli/<journey>.md`.

## User stories

- As a SubKit maintainer I want the cli journeys below to run every night, so that a regression on that surface opens a found-by-qa issue with evidence.

## Journeys

### 1. `maintainer-route-future-events-after-active-subscription-retarget`

- Who: Integration maintainer
- Given: Signed v12.1.6 on Managed Linux with controlled HTTP loopback receivers and the documented permissive setting of the disposable Engine. Real workflow events and no external services.
- When: Change the active target in the CLI and independently observe one workflow event before and one after the change.
- Read back through: CLI, HTTP and receiver journal
- Then:
  - The active subscription sends new matching events only to its new target. The independent subscription and the stored targets of earlier deliveries remain unchanged.

### 2. `member-manage-notification-inbox`

- Who: Workspace member
- Given: Isolated workspace. Inbox and pause state are checked; push notifications and desktop banners are outside the test.
- When: Pause and resume notifications, read new and existing entries and check the read status.
- Read back through: CLI and HTTP
- Then:
  - Entries stay visible; the pause state and the read markers can be retrieved independently.

### 3. `on-call-replay-selected-failed-outbound-delivery`

- Who: On-call operator
- Given: Signed v12.1.6 on Managed Linux with controlled HTTP loopback receivers and the documented permissive setting of the disposable Engine. Real workflow events and no external services.
- When: Select a real HTTP 503 delivery attempt in the CLI history, restore the receiver and replay the attempt once.
- Read back through: CLI, HTTP and receiver journal
- Then:
  - After the receiver is restored, the CLI command replays the selected delivery attempt with the original event. An attempt that already succeeded remains unchanged.

### 4. `operator-doctor-identifies-database-behind-live-engine-as-not-ready`

- Who: Engine operator
- Given: Managed Cloud Linux. Signed Engine and CLI, isolated PostgreSQL and local workspace, previously working synthetic operator profile and independent public HTTP readiness.
- When: Reopen doctor with a valid profile before, during and after stopping only PostgreSQL. Independently compare public health and readiness.
- Read back through: Public HTTP and signed Linux CLI
- Then:
  - Doctor identifies a live Engine with a failed database readiness check, advises DATABASE_URL and PostgreSQL, then reopens as reachable after recovery.

## Rules

- Add or extend a harness under `qa/` and register it in `qa/journeys/catalog.json`: set the journey's `status` to `automated`, its `suite` to the suite name and list the id in that suite's `cases`.
- A suite follows the journey contract in `qa/runner/README.md`: it starts SubKit from `qa/coverage/release-pin.json`, isolates its Compose project, writes a receipt with one verdict per journey and tears everything down.
- Expected behaviour comes from the criteria above and the SubKit documentation, never from the current implementation.
- When SubKit violates a criterion, keep the journey, set `status` to `known-failing` and describe the defect in `reason`. Never weaken a criterion to make a journey pass.
- Regenerate `qa/journeys/**/*.md` with `bun qa/runner/cli.ts specs` and keep `bun test qa/runner` green.
- Write every new or changed journey text in English.
- Do not change product code under `apps/`, `packages/` or `scripts/`.

## Acceptance criteria

- AC-1: `maintainer-route-future-events-after-active-subscription-retarget` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-2: `member-manage-notification-inbox` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-3: `on-call-replay-selected-failed-outbound-delivery` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-4: `operator-doctor-identifies-database-behind-live-engine-as-not-ready` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-5: `bun qa/runner/cli.ts run --target main --only <id>` runs each journey locally and writes its verdict.

## Edge cases

- When the environment cannot run a suite, the suite exits 77 and the runner reports the journey as `blocked`, not as `failed`.

## Out of scope

- Product fixes for the defects a journey finds; they follow as separate issues labelled `found-by-qa`.

## Open questions

- None.
