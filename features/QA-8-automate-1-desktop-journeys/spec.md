# QA-8: Automate 1 desktop journeys

## Summary

Turn 1 specified desktop journeys into automated journeys that the nightly runner executes. Each journey already has its acceptance criteria in `qa/journeys/desktop/<journey>.md`.

## User stories

- As a desktop user, I want the invitation form to tell me why an incomplete value is invalid and let me replace it, so I can correct a typo without restarting the app.
- As a QA maintainer, I want the nightly runner to verify this on the signed macOS app through native accessibility readback, so a regression in the form is caught before release.

## Journeys

### 1. `desktop-correct-malformed-invitation-input`

- Who: Desktop user
- Given: Hosted arm64 macOS, a signed DMG and an isolated profile. No valid server and no invitation redemption.
- When: Open the invitation form natively, submit an incomplete value and replace it.
- Read back through: Signed macOS Desktop
- Then:
  - The desktop app explains why the input is invalid and accepts the replacement text.

## Edge cases

- The form accepts the incomplete value without an explanation: the journey reports `failed`.
- The explanation appears but the field is locked or cleared so the replacement cannot be typed: the journey reports `failed`.
- The hosted macOS runner or signed DMG is unavailable: the journey reports `blocked` with the reason, never `passed`.

## Out of scope

- Redeeming a valid invitation or connecting to a real server.
- Windows and Linux desktop builds.
- Product changes under `apps/`, `packages/` or `scripts/`, except lowering the `qa/journeys/catalog.json` row in `apps/engine/scripts/audit/allowlists/german-text.txt` after the journey text is translated.
- Building a signed desktop DMG from an unreleased `main` commit.

## Rules

- Add or extend a harness under `qa/` and register it in `qa/journeys/catalog.json`: set the journey's `status` to `automated`, its `suite` to the suite name and list the id in that suite's `cases`.
- A suite follows the journey contract in `qa/runner/README.md`: it starts SubKit from `qa/coverage/release-pin.json`, isolates its Compose project, writes a receipt with one verdict per journey and tears everything down.
- Expected behaviour comes from the criteria above and the SubKit documentation, never from the current implementation.
- When SubKit violates a criterion, keep the journey, set `status` to `known-failing` and describe the defect in `reason`. Never weaken a criterion to make a journey pass.
- Regenerate `qa/journeys/**/*.md` with `bun qa/runner/cli.ts specs` and keep `bun test qa/runner` green.
- Write every new or changed journey text in English.
- Do not change product code under `apps/`, `packages/` or `scripts/`.

## Acceptance criteria

- AC-1: `desktop-correct-malformed-invitation-input` runs in the macOS desktop suite listed in `qa/journeys/catalog.json` against the latest signed release DMG (the existing signed-release desktop runner), reads its effect back through native accessibility, and records the release tag and its commit. It reports `passed`, or `failed` with the observed behaviour when SubKit violates a criterion above, or `blocked` with a reason when the signed DMG or the native macOS prerequisites are missing.
- AC-2: `bun qa/runner/cli.ts run --target <signed-tag> --platform macos-arm64 --only desktop-correct-malformed-invitation-input` runs the journey locally on macOS arm64 and writes its verdict.
