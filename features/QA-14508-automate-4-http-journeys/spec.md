# QA-14508: Automate 4 http journeys

## Summary

Turn 4 specified http journeys into automated journeys that the nightly runner executes. Each journey already has its acceptance criteria in `qa/journeys/http/<journey>.md`.

## User stories

- As a SubKit maintainer I want the http journeys below to run every night, so that a regression on that surface opens a found-by-qa issue with evidence.

## Journeys

### 1. `engine-agent-skill-installer-includes-same-engine-reference-set`

- Who: Release operator
- Given: Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.
- When: Read each page installed with the skill and compare with direct Engine requests.
- Read back through: HTTP + shell installer
- Then:
  - The override directory contains the expected reference pages, each identical to a new direct read from the serving Engine.

### 2. `engine-agent-skill-installer-writes-verbatim-skill-in-selected-directory`

- Who: Release operator
- Given: Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.
- When: Run the skill installer in a scratch override directory and read the public Markdown.
- Read back through: HTTP + shell installer
- Then:
  - The isolated installer creates the skill in its override directory, with the same bytes as the read-only Markdown route.

### 3. `engine-cli-bundle-serves-verifiable-release-manifest`

- Who: Release operator
- Given: Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.
- When: Fetch the manifest and detached signature and verify them using the release public key.
- Read back through: HTTP
- Then:
  - The served release checksum list and signature match the independently downloaded release and verify using the public key.

### 4. `engine-http-channel-protects-destination-with-rule`

- Who: Workspace member
- Given: Synthetic local workspace with two independent member identities.
- When: Exercise the documented HTTP operation and independently reopen the result.
- Read back through: HTTP
- Then:
  - A referenced destination cannot be removed; once its rule is removed the destination can be deleted.

## Rules

- Add or extend a harness under `qa/` and register it in `qa/journeys/catalog.json`: set the journey's `status` to `automated`, its `suite` to the suite name and list the id in that suite's `cases`.
- A suite follows the journey contract in `qa/runner/README.md`: it starts SubKit from `qa/coverage/release-pin.json`, isolates its Compose project, writes a receipt with one verdict per journey and tears everything down.
- Expected behaviour comes from the criteria above and the SubKit documentation, never from the current implementation.
- When SubKit violates a criterion, keep the journey, set `status` to `known-failing` and describe the defect in `reason`. Never weaken a criterion to make a journey pass.
- Regenerate `qa/journeys/**/*.md` with `bun qa/runner/cli.ts specs` and keep `bun test qa/runner` green.
- Write every new or changed journey text in English.
- Do not change product code under `apps/`, `packages/` or `scripts/`.

## Acceptance criteria

- AC-1: `engine-agent-skill-installer-includes-same-engine-reference-set` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-2: `engine-agent-skill-installer-writes-verbatim-skill-in-selected-directory` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-3: `engine-cli-bundle-serves-verifiable-release-manifest` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-4: `engine-http-channel-protects-destination-with-rule` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-5: `bun qa/runner/cli.ts run --target main --only <id>` runs each journey locally and writes its verdict.

## Edge cases

- When the environment cannot run a suite, the suite exits 77 and the runner reports the journey as `blocked`, not as `failed`.

## Out of scope

- Product fixes for the defects a journey finds; they follow as separate issues labelled `found-by-qa`.

## Open questions

- None.
