# QA-14480: Automate 4 desktop journeys

## Summary

Turn 4 specified desktop journeys into automated journeys that the nightly runner executes. Each journey already has its acceptance criteria in `qa/journeys/desktop/<journey>.md`.

## User stories

- As a SubKit maintainer I want the desktop journeys below to run every night, so that a regression on that surface opens a found-by-qa issue with evidence.

## Journeys

### 1. `desktop-chat-opens-public-website-with-no-allowed-sites`

- Who: Desktop user who lets SubKit act on their Mac from the chat
- Given: Hosted macos-15 arm64, newest signed Desktop DMG, disposable profile per journey, signed in to a workspace (needs the Engine sign-in fixture of #1566), timestamped Desktop app log and profile files.
- When: With personal use on and no allowed website, ask the chat to open https://example.com.
- Read back through: Signed macOS Desktop via native Accessibility on hosted arm64, with an HTTP readback of the device
- Then:
  - A public https website opens without an allowance or ask.
  - The allowances stay unchanged.

### 2. `desktop-private-address-refused-without-ask`

- Who: Desktop user who lets SubKit act on their Mac from the chat
- Given: Hosted macos-15 arm64, newest signed Desktop DMG, disposable profile per journey, signed in to a workspace (needs the Engine sign-in fixture of #1566), timestamped Desktop app log and profile files.
- When: Ask the chat to open http://192.168.1.10.
- Read back through: Signed macOS Desktop via native Accessibility on hosted arm64, with an HTTP readback of the device
- Then:
  - A private address is refused.
  - No ask appears.

### 3. `desktop-allow-app-from-ask-then-step-runs`

- Who: Desktop user who lets SubKit act on their Mac from the chat
- Given: Hosted macos-15 arm64, newest signed Desktop DMG, disposable profile per journey, signed in to a workspace (needs the Engine sign-in fixture of #1566), timestamped Desktop app log and profile files.
- When: Ask the chat to read a window of an app that is not allowed; select Allow in the ask; the chat retries.
- Read back through: Signed macOS Desktop via native Accessibility on hosted arm64, with an HTTP readback of the device
- Then:
  - The ask names the app.
  - After Allow the retried step runs.
  - The app keeps its signed identity in the allowances.

### 4. `desktop-decline-app-ask-nothing-done`

- Who: Desktop user who lets SubKit act on their Mac from the chat
- Given: Hosted macos-15 arm64, newest signed Desktop DMG, disposable profile per journey, signed in to a workspace (needs the Engine sign-in fixture of #1566), timestamped Desktop app log and profile files.
- When: Ask the chat to use an app that is not allowed; select Don’t allow.
- Read back through: Signed macOS Desktop via native Accessibility on hosted arm64, with an HTTP readback of the device
- Then:
  - The app is not added.
  - Nothing is sent to the app.

## Rules

- Add or extend a harness under `qa/` and register it in `qa/journeys/catalog.json`: set the journey's `status` to `automated`, its `suite` to the suite name and list the id in that suite's `cases`.
- A suite follows the journey contract in `qa/runner/README.md`: it starts SubKit from `qa/coverage/release-pin.json`, isolates its Compose project, writes a receipt with one verdict per journey and tears everything down.
- Expected behaviour comes from the criteria above and the SubKit documentation, never from the current implementation.
- When SubKit violates a criterion, keep the journey, set `status` to `known-failing` and describe the defect in `reason`. Never weaken a criterion to make a journey pass.
- Regenerate `qa/journeys/**/*.md` with `bun qa/runner/cli.ts specs` and keep `bun test qa/runner` green.
- Write every new or changed journey text in English.
- Do not change product code under `apps/`, `packages/` or `scripts/`.

## Acceptance criteria

- AC-1: `desktop-chat-opens-public-website-with-no-allowed-sites` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-2: `desktop-private-address-refused-without-ask` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-3: `desktop-allow-app-from-ask-then-step-runs` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-4: `desktop-decline-app-ask-nothing-done` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-5: `bun qa/runner/cli.ts run --target main --only <id>` runs each journey locally and writes its verdict.

## Edge cases

- When the environment cannot run a suite, the suite exits 77 and the runner reports the journey as `blocked`, not as `failed`.

## Out of scope

- Product fixes for the defects a journey finds; they follow as separate issues labelled `found-by-qa`.

## Open questions

- None.
