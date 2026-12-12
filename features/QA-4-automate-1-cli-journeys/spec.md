# QA-4: Automate the CLI journey for reviewing selected notes

## Summary

Automate the existing CLI journey for reviewing selected notes from the same category in chat. The nightly Linux runner tests the journey against current main, not a pinned release.

## User stories

- As a workspace member, I want to start a chat review from the CLI with only the notes I select, so another note in the same category is not included.
- As a QA maintainer, I want the nightly runner and a targeted local run to verify the saved review scope, so a misleading CLI response cannot hide a regression.

## Journeys

### 1. `chat-cli-starts-review-of-selected-same-category-notes`

- Who: Workspace member.
- Given: An isolated test environment with the Engine and signed Linux CLI built from current main, a synthetic workspace, and a separate authorized credential for HTTP readback.
- When:
  1. Create three synthetic notes in the same category and record their distinct IDs.
  2. List the member's existing conversations through HTTP to establish a baseline.
  3. Start a chat review from the signed CLI, explicitly passing the IDs of two notes and leaving the third unselected.
  4. Capture the CLI link and independently read back the member's conversations and the linked conversation's saved scope through HTTP.
- Then:
  - The CLI prints a link to exactly one new review conversation. The persisted scope contains exactly the two selected note IDs and excludes the unselected note from the same category.

The canonical journey is the entry for this ID in `qa/journeys/catalog.json`, with its generated description in `qa/journeys/cli/chat-cli-starts-review-of-selected-same-category-notes.md`.

## Rules

- Register the journey in the catalog with a Linux suite that supports the main subject. Set its status to `automated` unless a product defect is observed. In that case, keep it runnable as `known-failing` and record the defect in `reason`.
- Follow the isolation, receipt, evidence and teardown contract in `qa/runner/README.md`. Build the subject from current main using the existing main-target flow, without a fixed release version.
- Judge the expected behavior from the journey criteria and SubKit documentation. Do not weaken the criterion to make a run pass.
- Keep new and changed journey text in English. Regenerate the journey descriptions and keep the runner tests green.

## Acceptance criteria

- AC-1: The nightly Linux plan for current main includes the registered suite for `chat-cli-starts-review-of-selected-same-category-notes`. Its receipt reports `passed` only when the signed CLI links to exactly one new review conversation and independent HTTP readback confirms that the saved scope consists of the two selected IDs and excludes the third. An observed product violation produces `failed` with expected and actual behavior.
- AC-2: On a local runner with the required environment, `bun qa/runner/cli.ts run --target main --only chat-cli-starts-review-of-selected-same-category-notes` runs the journey and writes one verdict for its ID in the receipt.
- AC-3: `bun test qa/runner` passes, and `bun qa/runner/cli.ts specs --check` confirms the generated journey descriptions match the catalog.

## Edge cases

- A link to an existing conversation, multiple newly created conversations, a missing selected ID, or any extra ID in the saved scope fails the journey. CLI output alone cannot establish a pass.
- If the required runner environment is unavailable, the receipt reports `blocked` with the reason. Missing evidence is not a pass and does not by itself establish a product defect.

## Out of scope

- Product changes or fixes under `apps/`, `packages/` or `scripts/`.
- Other journeys, release-version verification, and changes to the nightly schedule.
- Real workspace data or production credentials.

## Open questions

- None.
