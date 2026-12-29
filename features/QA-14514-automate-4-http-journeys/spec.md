# QA-14514: Automate 4 http journeys

## Summary

Turn 4 specified http journeys into automated journeys that the nightly runner executes. Each journey already has its acceptance criteria in `qa/journeys/http/<journey>.md`.

## User stories

- As a SubKit maintainer I want the http journeys below to run every night, so that a regression on that surface opens a found-by-qa issue with evidence.

## Journeys

### 1. `files-clear-description-removes-search-match`

- Who: Intake curator
- Given: Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.
- When: Add a unique description, search for its term, and clear the description.
- Read back through: HTTP on signed Linux Engine
- Then:
  - Clearing an existing description removes the description-only search hit and keeps the file identity and name.

### 2. `files-content-history-retains-twenty-earlier-versions`

- Who: Intake curator
- Given: Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.
- When: Replace a synthetic file 21 times and independently reopen its history and download.
- Read back through: HTTP on signed Linux Engine
- Then:
  - After 21 replacements, version 22 is current, versions 21 through 2 remain, and version 1 has aged out.

### 3. `files-empty-metadata-patch-preserves-record`

- Who: Intake curator
- Given: Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.
- When: Send an empty metadata patch, then submit a valid description edit.
- Read back through: HTTP on signed Linux Engine
- Then:
  - An empty PATCH returns 400 bad_request without changing a file. A subsequent nonempty metadata edit is independently readable.

### 4. `files-human-description-filter-excludes-cleared`

- Who: Intake curator
- Given: Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.
- When: Save a manual description, list human-described files, then clear the description.
- Read back through: HTTP on signed Linux Engine
- Then:
  - A manual description appears under the human filter and clearing it removes the file from that filter while retaining its identity.

## Rules

- Add or extend a harness under `qa/` and register it in `qa/journeys/catalog.json`: set the journey's `status` to `automated`, its `suite` to the suite name and list the id in that suite's `cases`.
- A suite follows the journey contract in `qa/runner/README.md`: it starts SubKit from `qa/coverage/release-pin.json`, isolates its Compose project, writes a receipt with one verdict per journey and tears everything down.
- Expected behaviour comes from the criteria above and the SubKit documentation, never from the current implementation.
- When SubKit violates a criterion, keep the journey, set `status` to `known-failing` and describe the defect in `reason`. Never weaken a criterion to make a journey pass.
- Regenerate `qa/journeys/**/*.md` with `bun qa/runner/cli.ts specs` and keep `bun test qa/runner` green.
- Write every new or changed journey text in English.
- Do not change product code under `apps/`, `packages/` or `scripts/`.

## Acceptance criteria

- AC-1: `files-clear-description-removes-search-match` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-2: `files-content-history-retains-twenty-earlier-versions` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-3: `files-empty-metadata-patch-preserves-record` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-4: `files-human-description-filter-excludes-cleared` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-5: `bun qa/runner/cli.ts run --target main --only <id>` runs each journey locally and writes its verdict.

## Edge cases

- When the environment cannot run a suite, the suite exits 77 and the runner reports the journey as `blocked`, not as `failed`.

## Out of scope

- Product fixes for the defects a journey finds; they follow as separate issues labelled `found-by-qa`.

## Open questions

- None.
