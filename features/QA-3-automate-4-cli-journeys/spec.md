# QA-3: Automate 4 cli journeys

## Summary

Turn 4 specified cli journeys into automated journeys that the nightly runner executes. Each journey already has its acceptance criteria in `qa/journeys/cli/<journey>.md`. The runner subject (a signed build of current `main`) is the test target; v12.1.6 in the journey contexts is historical only.

## User stories

- As a workspace auditor, I want a filtered CLI export of a long audit ledger to contain every event once and in order, so I can rely on it beyond the HTTP list ceiling.
- As a catalog curator, I want category purposes, aliases and counts to behave the same through HTTP and the CLI, so what I curate is what every reader sees.
- As a QA maintainer, I want the nightly runner and a targeted local run to verify these four journeys on current `main`, so a regression is caught before release.

## Journeys

### 1. `auditor-exports-complete-ledger-beyond-list-ceiling`

- Who: Workspace auditor
- Given: Signed Linux Engine built from the runner subject (current `main`) on Managed Cloud Linux, synthetic fixtures, independent readback, verified teardown.
- When: Stream a filtered audit ledger with more than 500 persisted events to a CLI output file, then reconcile every ID and order against independently paginated HTTP reads.
- Read back through: Signed Linux CLI export and independently paged HTTP audit list
- Then:
  - The filtered CLI NDJSON file contains every persisted update once and in the same order as independent page-by-page HTTP readback.

### 2. `catalog-category-clear-purpose-without-moving-members`

- Who: Catalog curator
- Given: Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.
- When: Save a manual Unicode purpose and an alias, clear the purpose and read the category and item from a separate account.
- Read back through: HTTP + CLI
- Then:
  - Saving a null purpose without preserving the old one clears the manual purpose but keeps aliases and category members.

### 3. `catalog-category-counts-reconcile-distinct-resource-kinds`

- Who: Catalog curator
- Given: Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.
- When: Classify one item of each of three kinds, confirm each object with a separate HTTP reader and compare the signed CLI categories list.
- Read back through: HTTP + CLI
- Then:
  - One workflow, one file and one inbox item in the same category contribute one to each kind and three in total in both HTTP and CLI.

### 4. `category-alias-accepts-eighty-unicode-characters`

- Who: Catalog curator
- Given: Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.
- When: Save an 80-character supplementary-plane alias after an ASCII control.
- Read back through: HTTP + CLI
- Then:
  - An alias of 80 Unicode characters fits the OpenAPI maxLength, independently of its UTF-16 width.

## Edge cases

- The ledger has exactly the list ceiling plus one event: the export still contains every event; a missing, duplicated or reordered ID reports `failed` with the first divergent position.
- Clearing the purpose also drops an alias or moves a member: the journey reports `failed`.
- Counts differ between HTTP and CLI, or one kind is counted twice: the journey reports `failed` with both readbacks.
- An 80-character supplementary-plane alias (160 UTF-16 code units) is refused, or an 81-character alias is accepted: the journey reports `failed`.
- A runner prerequisite (signed subject, PostgreSQL, Compose) is missing: the journey reports `blocked` with the reason, never `passed`.

## Out of scope

- Product changes under `apps/`, `packages/` or `scripts/`, except the German-text budget entries below.
- Replaying a historical release such as v12.1.6 as the test target.
- Automating other cli journeys.

## Rules

- Add or extend a harness under `qa/` and register it in `qa/journeys/catalog.json`: set the journey's `status` to `automated`, its `suite` to the suite name and list the id in that suite's `cases`.
- A suite follows the journey contract in `qa/runner/README.md`: it starts the runner-selected subject, isolates its Compose project, writes a receipt with one verdict per journey and tears everything down.
- Expected behaviour comes from the criteria above and the SubKit documentation, never from the current implementation.
- When SubKit violates a criterion, keep the journey, set `status` to `known-failing` and describe the defect in `reason`. Never weaken a criterion to make a journey pass.
- Regenerate `qa/journeys/**/*.md` with `bun qa/runner/cli.ts specs` and keep `bun test qa/runner` green.
- Write every new or changed journey text in English. Translating the audit journey may lower its own entries in `apps/engine/scripts/audit/allowlists/german-text.txt`; this is the only permitted change outside `qa/`.
- Do not change product code under `apps/`, `packages/` or `scripts/`.

## Acceptance criteria

- AC-1: `auditor-exports-complete-ledger-beyond-list-ceiling` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-2: `catalog-category-clear-purpose-without-moving-members` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-3: `catalog-category-counts-reconcile-distinct-resource-kinds` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-4: `category-alias-accepts-eighty-unicode-characters` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-5: `bun qa/runner/cli.ts run --target main --only <id>` runs each journey locally and writes its verdict.

## Open questions

- None.
