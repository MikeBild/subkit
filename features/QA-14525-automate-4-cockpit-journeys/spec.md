# QA-14525: Automate 4 cockpit journeys

## Summary

Turn 4 specified cockpit journeys into automated journeys that the nightly runner executes. Each journey already has its acceptance criteria in `qa/journeys/cockpit/<journey>.md`.

## User stories

- As a SubKit maintainer I want the cockpit journeys below to run every night, so that a regression on that surface opens a found-by-qa issue with evidence.

## Journeys

### 1. `chat-member-finds-task-run-only-via-task`

- Who: Workspace member
- Given: Signed v12.1.6 Engine in Managed Cloud, synthetic workspace and independent HTTP credential.
- When: Open the task's run conversation and keep it out of the normal chat history.
- Read back through: Cockpit Chat and Tasks, HTTP task and conversation readback
- Then:
  - The owner's normal Cockpit chat list includes the ordinary control conversation and excludes the task run conversation. The Runs tab still opens that exact task run conversation.

### 2. `chat-member-renew-personal-rule-and-verify-expiry`

- Who: Workspace member in the browser
- Given: Signed Engine and Cockpit, local OIDC test provider, deterministic model and synthetic shift notes.
- When: Use Renew in Settings › Rules, then read the expiry after a reload and through the audit independently.
- Read back through: Cockpit, HTTP and local receiver
- Then:
  - The manual renewal sets the lifetime of the same rule to 90 days from now.

### 3. `cli-clipper-install-update-preserves-and-selects-profile-destination`

- Who: CLI user
- Given: Signed CLI and Clipper ZIP in an isolated Linux profile. Chromium blocked the extension by policy; sign-in, browser capture and inbox handoff remained blocked.
- When: Install the Clipper via the CLI, switch the CLI profile, update the existing installation and check a new and an explicitly addressed installation.
- Read back through: Cockpit and independent HTTP readback
- Then:
  - The existing installation keeps its address. A new installation uses the active profile or the explicit destination, without changing other installations.

### 4. `cli-refuse-restore-of-current-file-version`

- Who: File curator
- Given: Signatures and Linux binary checksums verified. Isolated signed Engine, Compose storage, synthetic credentials and independent loopback HTTP.
- When: Restore the current version by CLI, read history and bytes as a separate member, then restore an earlier version as the positive control.
- Read back through: Signed Linux CLI, independent HTTP member readback and Cockpit version history
- Then:
  - The current file version returns HTTP 409 current_version without changing history; restoring an earlier version succeeds and appends a version with its original bytes.

## Rules

- Add or extend a harness under `qa/` and register it in `qa/journeys/catalog.json`: set the journey's `status` to `automated`, its `suite` to the suite name and list the id in that suite's `cases`.
- A suite follows the journey contract in `qa/runner/README.md`: it starts SubKit from `qa/coverage/release-pin.json`, isolates its Compose project, writes a receipt with one verdict per journey and tears everything down.
- Expected behaviour comes from the criteria above and the SubKit documentation, never from the current implementation.
- When SubKit violates a criterion, keep the journey, set `status` to `known-failing` and describe the defect in `reason`. Never weaken a criterion to make a journey pass.
- Regenerate `qa/journeys/**/*.md` with `bun qa/runner/cli.ts specs` and keep `bun test qa/runner` green.
- Write every new or changed journey text in English.
- Do not change product code under `apps/`, `packages/` or `scripts/`.

## Acceptance criteria

- AC-1: `chat-member-finds-task-run-only-via-task` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-2: `chat-member-renew-personal-rule-and-verify-expiry` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-3: `cli-clipper-install-update-preserves-and-selects-profile-destination` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-4: `cli-refuse-restore-of-current-file-version` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-5: `bun qa/runner/cli.ts run --target main --only <id>` runs each journey locally and writes its verdict.

## Edge cases

- When the environment cannot run a suite, the suite exits 77 and the runner reports the journey as `blocked`, not as `failed`.

## Out of scope

- Product fixes for the defects a journey finds; they follow as separate issues labelled `found-by-qa`.

## Open questions

- None.
