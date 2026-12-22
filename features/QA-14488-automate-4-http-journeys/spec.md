# QA-14488: Automate 4 http journeys

## Summary

Turn 4 specified http journeys into automated journeys that the nightly runner executes. Each journey already has its acceptance criteria in `qa/journeys/http/<journey>.md`.

## User stories

- As a SubKit maintainer I want the http journeys below to run every night, so that a regression on that surface opens a found-by-qa issue with evidence.

## Journeys

### 1. `branding-administrator-rejects-over-limit-pixel-count`

- Who: Workspace administrator
- Given: Managed Cloud signed Linux Engine, disposable Compose project and synthetic accounts.
- When: Save a valid logo at the documented four-megapixel boundary, then reject a minimally larger logo without changing the saved asset or revision.
- Read back through: HTTP using separate administrator credentials
- Then:
  - A 4,000,000-pixel PNG is accepted. A 4,002,000-pixel PNG is rejected with HTTP 400 branding_image_invalid and the previous logo and revision remain unchanged.

### 2. `catalog-category-open-intake-counters-track-review-transition`

- Who: Catalog curator
- Given: Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.
- When: Move one of two inbox items into review and reopen each item using the independent reader.
- Read back through: HTTP
- Then:
  - Advancing one of two inbox items into review changes the category counters from two collected to one collected and one reviewing without changing total inventory.

### 3. `category-alias-normalization-collapses-equivalent-labels`

- Who: Catalog curator
- Given: Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.
- When: Save equivalent Unicode and case spellings alongside other aliases.
- Read back through: HTTP
- Then:
  - Equivalent Unicode and case spellings remain a single saved alias while a distinct label remains separate.

### 4. `category-last-member-removal-invalidates-edit`

- Who: Catalog curator
- Given: Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.
- When: Move the last member out after a successful metadata update and submit a subsequent edit.
- Read back through: HTTP
- Then:
  - An edit for a category whose last object moved out is refused with 409 conflict and does not recreate the empty category.

## Rules

- Add or extend a harness under `qa/` and register it in `qa/journeys/catalog.json`: set the journey's `status` to `automated`, its `suite` to the suite name and list the id in that suite's `cases`.
- A suite follows the journey contract in `qa/runner/README.md`: it starts SubKit from `qa/coverage/release-pin.json`, isolates its Compose project, writes a receipt with one verdict per journey and tears everything down.
- Expected behaviour comes from the criteria above and the SubKit documentation, never from the current implementation.
- When SubKit violates a criterion, keep the journey, set `status` to `known-failing` and describe the defect in `reason`. Never weaken a criterion to make a journey pass.
- Regenerate `qa/journeys/**/*.md` with `bun qa/runner/cli.ts specs` and keep `bun test qa/runner` green.
- Write every new or changed journey text in English.
- Do not change product code under `apps/`, `packages/` or `scripts/`.

## Acceptance criteria

- AC-1: `branding-administrator-rejects-over-limit-pixel-count` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-2: `catalog-category-open-intake-counters-track-review-transition` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-3: `category-alias-normalization-collapses-equivalent-labels` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-4: `category-last-member-removal-invalidates-edit` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-5: `bun qa/runner/cli.ts run --target main --only <id>` runs each journey locally and writes its verdict.

## Edge cases

- When the environment cannot run a suite, the suite exits 77 and the runner reports the journey as `blocked`, not as `failed`.

## Out of scope

- Product fixes for the defects a journey finds; they follow as separate issues labelled `found-by-qa`.

## Open questions

- None.
