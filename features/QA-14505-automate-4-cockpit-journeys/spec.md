# QA-14505: Automate 4 cockpit journeys

## Summary

Turn 4 specified cockpit journeys into automated journeys that the nightly runner executes. Each journey already has its acceptance criteria in `qa/journeys/cockpit/<journey>.md`.

## User stories

- As a SubKit maintainer I want the cockpit journeys below to run every night, so that a regression on that surface opens a found-by-qa issue with evidence.

## Journeys

### 1. `branding-keeps-signed-out-login-at-product-default`

- Who: Workspace administrator
- Given: Managed Cloud signed Linux Engine, disposable Compose project and synthetic accounts.
- When: Publish workspace branding and confirm a fresh signed-out login retains SubKit appearance while a signed-in member receives the workspace branding.
- Read back through: Cockpit Chromium and independent HTTP
- Then:
  - A fresh unbranded login retains the SubKit title and does not show the workspace subtitle after customization, while a fresh signed-in Cockpit displays the subtitle.

### 2. `branding-preserve-accessible-attribution-after-customization`

- Who: Workspace branding administrator
- Given: Managed Cloud, signed Engine, isolated Compose project and synthetic workspace.
- When: Save a custom subtitle and palette, read persisted branding, then open a new browser session and inspect the accessibility tree.
- Read back through: HTTP save and readback, fresh signed-in Cockpit
- Then:
  - A fresh signed-in Cockpit session exposes the powered by SubKit credit in its accessibility tree while custom branding is active.

### 3. `chat-composer-capacity-recovery-preserves-queue`

- Who: Workspace member
- Given: Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.
- When: Try to add an eleventh file, remove one of the ten existing entries, then try again.
- Read back through: Cockpit and public HTTP readback
- Then:
  - While the list is full, nothing changes partially; after the removal, the list accepts the new file.

### 4. `chat-composer-claim-only-selected-files`

- Who: Workspace member
- Given: Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.
- When: Take over two of three provided files in the documented way and open the conversation fresh.
- Read back through: Cockpit and public HTTP readback
- Then:
  - Exactly the selected files move to the conversation; the third stays in the composer.

## Rules

- Add or extend a harness under `qa/` and register it in `qa/journeys/catalog.json`: set the journey's `status` to `automated`, its `suite` to the suite name and list the id in that suite's `cases`.
- A suite follows the journey contract in `qa/runner/README.md`: it starts SubKit from `qa/coverage/release-pin.json`, isolates its Compose project, writes a receipt with one verdict per journey and tears everything down.
- Expected behaviour comes from the criteria above and the SubKit documentation, never from the current implementation.
- When SubKit violates a criterion, keep the journey, set `status` to `known-failing` and describe the defect in `reason`. Never weaken a criterion to make a journey pass.
- Regenerate `qa/journeys/**/*.md` with `bun qa/runner/cli.ts specs` and keep `bun test qa/runner` green.
- Write every new or changed journey text in English.
- Do not change product code under `apps/`, `packages/` or `scripts/`.

## Acceptance criteria

- AC-1: `branding-keeps-signed-out-login-at-product-default` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-2: `branding-preserve-accessible-attribution-after-customization` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-3: `chat-composer-capacity-recovery-preserves-queue` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-4: `chat-composer-claim-only-selected-files` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-5: `bun qa/runner/cli.ts run --target main --only <id>` runs each journey locally and writes its verdict.

## Edge cases

- When the environment cannot run a suite, the suite exits 77 and the runner reports the journey as `blocked`, not as `failed`.

## Out of scope

- Product fixes for the defects a journey finds; they follow as separate issues labelled `found-by-qa`.

## Open questions

- None.
