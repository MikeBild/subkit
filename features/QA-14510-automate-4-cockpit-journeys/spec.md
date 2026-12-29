# QA-14510: Automate 4 cockpit journeys

## Summary

Turn 4 specified cockpit journeys into automated journeys that the nightly runner executes. Each journey already has its acceptance criteria in `qa/journeys/cockpit/<journey>.md`.

## User stories

- As a SubKit maintainer I want the cockpit journeys below to run every night, so that a regression on that surface opens a found-by-qa issue with evidence.

## Journeys

### 1. `chat-composer-discover-staged-file-on-focus`

- Who: Workspace member
- Given: Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.
- When: Stage a file for the open chat and focus the browser again.
- Read back through: Cockpit and public HTTP read
- Then:
  - The composer offers the new entry and the file stays readable independently.

### 2. `chat-composer-keeps-private-handoff-with-its-owner`

- Who: Workspace member
- Given: Two synthetic members with isolated browser sessions and separate keys, signed release container and exact bytes through the public API.
- When: Stage a pending handoff, reopen chat as a different member, attempt removal and handoff, and then claim it as its owner.
- Read back through: Cockpit chat composer, documented HTTP API
- Then:
  - The other member sees no pending item and both mutations are refused. The owner still claims the exact file.

### 3. `chat-composer-reject-stale-selection-atomically`

- Who: Workspace member
- Given: Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.
- When: Claim a valid ID and a removed ID together, then repeat with only the valid ID.
- Read back through: Cockpit and public HTTP read
- Then:
  - The first claim has no partial effect; the corrected selection attaches exactly one file.

### 4. `chat-composer-rejects-oversized-attachment-without-creating-file`

- Who: Workspace member
- Given: Signed release container, synthetic bytes, independent same-member readback and fresh Chromium session.
- When: Submit a text attachment one byte above 5 MiB while another file is pending, then submit one exactly at the limit and reopen the tray.
- Read back through: Documented composer HTTP surface, separate Cockpit session and file inventory
- Then:
  - The oversized attachment returns HTTP 413 and changes neither the tray nor stored file IDs. The exact-limit attachment is accepted with identical content.

## Rules

- Add or extend a harness under `qa/` and register it in `qa/journeys/catalog.json`: set the journey's `status` to `automated`, its `suite` to the suite name and list the id in that suite's `cases`.
- A suite follows the journey contract in `qa/runner/README.md`: it starts SubKit from `qa/coverage/release-pin.json`, isolates its Compose project, writes a receipt with one verdict per journey and tears everything down.
- Expected behaviour comes from the criteria above and the SubKit documentation, never from the current implementation.
- When SubKit violates a criterion, keep the journey, set `status` to `known-failing` and describe the defect in `reason`. Never weaken a criterion to make a journey pass.
- Regenerate `qa/journeys/**/*.md` with `bun qa/runner/cli.ts specs` and keep `bun test qa/runner` green.
- Write every new or changed journey text in English.
- Do not change product code under `apps/`, `packages/` or `scripts/`.

## Acceptance criteria

- AC-1: `chat-composer-discover-staged-file-on-focus` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-2: `chat-composer-keeps-private-handoff-with-its-owner` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-3: `chat-composer-reject-stale-selection-atomically` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-4: `chat-composer-rejects-oversized-attachment-without-creating-file` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-5: `bun qa/runner/cli.ts run --target main --only <id>` runs each journey locally and writes its verdict.

## Edge cases

- When the environment cannot run a suite, the suite exits 77 and the runner reports the journey as `blocked`, not as `failed`.

## Out of scope

- Product fixes for the defects a journey finds; they follow as separate issues labelled `found-by-qa`.

## Open questions

- None.
