# QA-5: Automate 4 MCP journeys

## Summary

Make four existing MCP journeys runnable by the nightly QA runner against current `main`. Their behavioral contracts are the corresponding entries in `qa/journeys/catalog.json` and the generated journey descriptions in `qa/journeys/mcp/`.

## User stories

- As a QA maintainer, I want the nightly runner to exercise these four MCP journeys on current main so that I can detect regressions in branding, note reviews, and integration discovery.
- As a reviewer, I want to run any of the four journeys on its own and compare results across MCP and HTTP so that I can distinguish a product defect from a test environment failure.

## Journeys

### 1. `branding-member-fetches-mcp-logo-without-inline-metadata-bytes`

- Who: Workspace MCP author.
- Given: A disposable Managed Cloud Engine instance built from current main, synthetic accounts, and a saved synthetic workspace logo.
- When: Read the workspace branding metadata over MCP, explicitly fetch the logo for the same revision and theme over MCP, and fetch that logo through the independent HTTP endpoint.
- Read back through: MCP authoring mode and independent Engine HTTP.
- Then:
  - The MCP metadata indicates that the saved logo exists without including inline logo bytes.
  - The explicit MCP fetch returns a normalized PNG with the same bytes as the independent HTTP response.

### 2. `chat-mcp-review-keeps-selection-after-http-followup`

- Who: Workspace member.
- Given: A disposable Managed Cloud Engine instance built from current main, two synthetic intake notes in the same category, and an independent HTTP credential.
- When: Start an MCP note review with only the first note's intake ID. Read the initial selection through HTTP, send an HTTP follow-up asking to consider the second note, then read the same conversation and the second note through HTTP.
- Read back through: HTTP MCP authoring and the independent Engine HTTP conversation and intake APIs.
- Then:
  - The selection is locked to exactly the first note's ID both before and after the follow-up.
  - The follow-up is persisted in the original conversation, and the second note is still independently readable without being added to the selection.

### 3. `integration-catalog-category-counts-cover-full-inventory`

- Who: Workspace member.
- Given: Two isolated synthetic identities and a fixture inventory with two integrations in one category and one in another.
- When: Request an integration page limited to one row through Engine HTTP, then list each fixture category separately through MCP.
- Read back through: Engine HTTP for the page and its category summary, and MCP for independent category-filtered lists.
- Then:
  - The HTTP page contains exactly one row. Its category summary still reports counts of two and one for the respective categories, matching the separate MCP lists.

### 4. `integration-connector-description-search-reconciles-mcp-detail`

- Who: Workspace member.
- Given: Two isolated synthetic identities and a target and comparison integration. The target's keyword occurs only in its description and is absent from the comparison integration.
- When: Search the integration catalog through Engine HTTP for the description-only keyword. Retrieve the matching integration by ID through MCP.
- Read back through: Engine HTTP search and independent MCP detail.
- Then:
  - The search returns exactly the target integration, not the comparison integration. Its MCP detail has the same ID and shows the full saved description.

## Rules

- Register each journey in `qa/journeys/catalog.json` with its suite and include its ID in that suite's cases. Use `automated` for a passing journey and `known-failing` with the observed defect in `reason` for a journey that proves a product failure. Both remain runnable.
- Follow the contract in `qa/runner/README.md`. Use the runner-selected subject, disposable Compose projects, synthetic data and separate credentials where specified. Write one receipt with a verdict per journey ID, capture redacted evidence, and tear down the suite's resources.
- Use current main for verification. The `main` target builds the checkout, so verify and record the subject commit. The runner-generated `qa/coverage/release-pin.json` describes the selected subject for the run and must not override it with a fixed release.
- Derive expected behavior from the journey criteria and SubKit documentation. Do not weaken assertions to make a journey pass.
- Write all new or changed journey text in English. Regenerate the generated journey descriptions with `bun qa/runner/cli.ts specs`. Keep `bun test qa/runner` and `bun qa/runner/cli.ts specs --check` green.

## Acceptance criteria

- AC-1: The registered branding journey records a `passed` verdict on the current-main subject only when MCP metadata identifies the saved logo without inline bytes and the explicit MCP PNG matches the independent HTTP download byte for byte. It records `failed` with expected and actual behavior if SubKit violates that contract.
- AC-2: The registered note-review journey records `passed` only when independent HTTP readback shows the first note is the sole locked selection before and after the follow-up, the follow-up is persisted in the same conversation, and the excluded note remains readable. It records `failed` with expected and actual behavior if SubKit violates that contract.
- AC-3: The registered category-count journey records `passed` only when the one-row HTTP page reports both full fixture category counts and those counts match the separate MCP lists. It records `failed` with expected and actual behavior if SubKit violates that contract.
- AC-4: The registered description-search journey records `passed` only when the HTTP search returns exactly the target and independent MCP detail returns its ID and full saved description. It records `failed` with expected and actual behavior if SubKit violates that contract.
- AC-5: On a local runner with the documented prerequisites, `bun qa/runner/cli.ts run --target main --only <id>` accepts each of the four IDs individually, identifies the current-main subject, and writes that journey's verdict.

## Edge cases

- A one-row page must not reduce the category summary to only the visible row. A comparison integration must not match the target's description-only keyword.
- Naming another note from the same category in the HTTP follow-up must not unlock, replace, or expand the explicit selection.
- A missing environment prerequisite produces a blocked result with a reason under the runner contract, not a pass or a product failure. A blocked run is not evidence that the behavioral criterion was verified.

## Out of scope

- Product fixes and changes outside `qa/`.
- Automating other journeys, changing product contracts, or making a historical release the verification target.

## Open questions

- None.
