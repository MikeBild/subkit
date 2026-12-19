# QA-14471: Automate 4 desktop journeys

## Summary

Turn 4 specified desktop journeys into automated journeys that the nightly runner executes. Each journey already has its acceptance criteria in `qa/journeys/desktop/<journey>.md`.

## User stories

- As a SubKit maintainer I want the desktop journeys below to run every night, so that a regression on that surface opens a found-by-qa issue with evidence.

## Journeys

### 1. `desktop-chat-offers-browser-with-no-allowed-website`

- Who: Desktop user who lets SubKit act on their Mac from the chat
- Given: Engine journey test with a disposable PostgreSQL; the real SubKit Desktop runner (runRunner) runs in-process against the Engine, signed in as a desktop device of the person; the agent-desktop helper is the fake helper fixture.
- When: The desktop signs in, enrolls its runner with personal use on and no allowed website; the person asks the chat to compare offers.
- Read back through: Engine journey test (bun run verify journey) with the real desktop runner and the Engine database
- Then:
  - The device reports browser for personal use with zero allowed websites.
  - The chat turn offers browser_open.

### 2. `desktop-chat-names-missing-macos-permissions`

- Who: Desktop user who lets SubKit act on their Mac from the chat
- Given: Engine journey test with a disposable PostgreSQL; the real SubKit Desktop runner (runRunner) runs in-process against the Engine, signed in as a desktop device of the person; the agent-desktop helper is the fake helper fixture.
- When: The runner reports Accessibility and Screen Recording as missing; the person asks the chat to read a window of Numbers.
- Read back through: Engine journey test (bun run verify journey) with the real desktop runner and the Engine database
- Then:
  - No computer tool is offered while the permissions are missing.
  - The device status note names Accessibility and Screen Recording.

### 3. `desktop-chat-asks-to-allow-app-not-allowed-yet`

- Who: Desktop user who lets SubKit act on their Mac from the chat
- Given: Engine journey test with a disposable PostgreSQL; the real SubKit Desktop runner (runRunner) runs in-process against the Engine, signed in as a desktop device of the person; the agent-desktop helper is the fake helper fixture.
- When: With both permissions granted, the chat reads the window of Numbers, which is not in the allowed apps.
- Read back through: Engine journey test (bun run verify journey) with the real desktop runner and the Engine database
- Then:
  - The step result says the person was asked and the step can be retried.
  - The desktop app receives ask_app for the app.

### 4. `desktop-chat-names-personal-use-off`

- Who: Desktop user who lets SubKit act on their Mac from the chat
- Given: Engine journey test with a disposable PostgreSQL; the real SubKit Desktop runner (runRunner) runs in-process against the Engine, signed in as a desktop device of the person; the agent-desktop helper is the fake helper fixture.
- When: Personal use is switched off in SubKit Desktop; the person asks the chat to open amazon.de.
- Read back through: Engine journey test (bun run verify journey) with the real desktop runner and the Engine database
- Then:
  - No device tool is offered.
  - The note says personal use is off and how to turn it on.

## Rules

- Add or extend a harness under `qa/` and register it in `qa/journeys/catalog.json`: set the journey's `status` to `automated`, its `suite` to the suite name and list the id in that suite's `cases`.
- A suite follows the journey contract in `qa/runner/README.md`: it starts SubKit from `qa/coverage/release-pin.json`, isolates its Compose project, writes a receipt with one verdict per journey and tears everything down.
- Expected behaviour comes from the criteria above and the SubKit documentation, never from the current implementation.
- When SubKit violates a criterion, keep the journey, set `status` to `known-failing` and describe the defect in `reason`. Never weaken a criterion to make a journey pass.
- Regenerate `qa/journeys/**/*.md` with `bun qa/runner/cli.ts specs` and keep `bun test qa/runner` green.
- Write every new or changed journey text in English.
- Do not change product code under `apps/`, `packages/` or `scripts/`.

## Acceptance criteria

- AC-1: `desktop-chat-offers-browser-with-no-allowed-website` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-2: `desktop-chat-names-missing-macos-permissions` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-3: `desktop-chat-asks-to-allow-app-not-allowed-yet` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-4: `desktop-chat-names-personal-use-off` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-5: `bun qa/runner/cli.ts run --target main --only <id>` runs each journey locally and writes its verdict.

## Edge cases

- When the environment cannot run a suite, the suite exits 77 and the runner reports the journey as `blocked`, not as `failed`.

## Out of scope

- Product fixes for the defects a journey finds; they follow as separate issues labelled `found-by-qa`.

## Open questions

- None.
