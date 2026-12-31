# QA-14517: Automate 2 cockpit journeys

## Summary

Turn 2 specified cockpit journeys into automated journeys that the nightly runner executes. Each journey already has its acceptance criteria in `qa/journeys/cockpit/<journey>.md`.

## User stories

- As a SubKit maintainer I want the cockpit journeys below to run every night, so that a regression on that surface opens a found-by-qa issue with evidence.

## Journeys

### 1. `chat-member-delete-selected-conversation-preserving-sibling`

- Who: Workspace member
- Given: Signed Linux Engine v12.1.6, Chromium, a synthetic member and the bundled mock for model responses. Isolated test data, no Slack.
- When: Create two similarly named chats. Open the draft chat, choose Delete in its menu and confirm the dialog for exactly this chat.
- Read back through: Cockpit chat and independent HTTP queries
- Then:
  - After confirmation exactly the selected chat is removed from the list and can no longer be retrieved. The other chat stays available with its history unchanged.

### 2. `chat-member-find-own-thread-among-identical-peer-titles`

- Who: Two workspace members
- Given: Managed Cloud, signed Engine and fresh Cockpit sessions, bundled model mock, independent personal HTTP queries.
- When: Search the exact shared title from both member principals and reopen each result independently.
- Read back through: Signed Cockpit Chromium and HTTP
- Then:
  - Each member’s fresh personal search returns exactly their own matching thread when a peer has the identical title.

## Rules

- Add or extend a harness under `qa/` and register it in `qa/journeys/catalog.json`: set the journey's `status` to `automated`, its `suite` to the suite name and list the id in that suite's `cases`.
- A suite follows the journey contract in `qa/runner/README.md`: it starts SubKit from `qa/coverage/release-pin.json`, isolates its Compose project, writes a receipt with one verdict per journey and tears everything down.
- Expected behaviour comes from the criteria above and the SubKit documentation, never from the current implementation.
- When SubKit violates a criterion, keep the journey, set `status` to `known-failing` and describe the defect in `reason`. Never weaken a criterion to make a journey pass.
- Regenerate `qa/journeys/**/*.md` with `bun qa/runner/cli.ts specs` and keep `bun test qa/runner` green.
- Write every new or changed journey text in English.
- Do not change product code under `apps/`, `packages/` or `scripts/`.

## Acceptance criteria

- AC-1: `chat-member-delete-selected-conversation-preserving-sibling` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-2: `chat-member-find-own-thread-among-identical-peer-titles` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-3: `bun qa/runner/cli.ts run --target main --only <id>` runs each journey locally and writes its verdict.

## Edge cases

- When the environment cannot run a suite, the suite exits 77 and the runner reports the journey as `blocked`, not as `failed`.

## Out of scope

- Product fixes for the defects a journey finds; they follow as separate issues labelled `found-by-qa`.

## Open questions

- None.
