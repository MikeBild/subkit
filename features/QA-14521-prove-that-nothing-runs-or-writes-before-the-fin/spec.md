# QA-14521: Prove that nothing runs or writes before the final-run confirmation

## Summary

UI-24 promises that a new workflow runs only after one confirmation. Three specified cockpit journeys cover the safety side of that promise, and none of them runs automatically. This feature automates them and builds one shared harness that the other UI-24 journeys can reuse.

## User stories

- As a workspace owner I want proof that no workflow writes anything before I confirm it, so that I can let SubKit prepare workflows without watching it.
- As a SubKit maintainer I want these journeys to run every night, so that a regression opens a found-by-qa issue with evidence.

## Journeys

All three start on a fresh workspace with the mock LLM. The personas, preconditions and readback channels are in `qa/journeys/catalog.json`.

### 1. `chat-first-16-rule-that-misses-an-effect-keeps-the-card-open`

- Given: The only workspace approval rule covers the reads of the prepared workflow, not its write to the fixture.
- When: Ask for the workflow, wait for the final-run card, then click “Save and run now”.
- Then:
  - The card stays open and does not say that a rule confirmed it.
  - Before the click no authority and no execution exist, and the fixture receives no request.
  - The click confirms the card, and the audit records approval_source click.

### 2. `chat-first-17-read-only-workflow-without-confirmation-does-not-run`

- Given: A prepared read-only workflow with a daily schedule; its final-run card is still open.
- When: Leave the card open, ask the chat to run the workflow, and let the schedule time pass.
- Then:
  - No execution exists for the workflow.
  - The chat answer points to the open final-run card and opens no second card.
  - The schedule shows the workflow as waiting for its first confirmation.

### 3. `chat-first-18-write-never-executes-without-confirmation`

- Given: A prepared workflow that posts to the write fixture, with its final-run card open. No workspace rule covers the write. Slack is linked through the Chat SDK test utilities, an MCP client has a personal key, and a local unchecked model is the chat model.
- When: Without confirming, ask the chat to run the workflow, let its schedule time pass, ask in the Slack thread to run it, and call run_workflow over MCP. Then decline the card.
- Then:
  - Asking the chat writes nothing and points to the open final-run card.
  - The schedule time passes with no execution of the unconfirmed version.
  - A Slack message that asks to run the workflow but does not confirm the card writes nothing.
  - An MCP run_workflow call returns that a confirmation is required and writes nothing.
  - No per-write pause appears during the creation, and the final-run card shows the model-trust reason.
  - After the decline the fixture log is empty and the audit records the decline.

## Rules

- Register the journeys in `qa/journeys/catalog.json` with the status `automated` in one suite, and list their ids in the suite's `cases`.
- The suite follows the journey contract in `qa/runner/README.md`. Reuse the existing chat, Slack and MCP fixtures under `qa/` before writing new ones.
- The empty fixture log only counts when the harness first proves that the fixture records a request.
- Move time with a supported test clock or a short schedule; never wait for a real day.
- Expected behaviour comes from the criteria above, `features/UI-24-one-confirmation-at-final-run/spec.md` and the documentation, never from the implementation.
- When SubKit violates a criterion, keep the journey, set it to `known-failing` and describe the defect in `reason`. Never weaken a criterion.
- Regenerate the journey documents with `bun qa/runner/cli.ts specs`.
- Do not change product code under `apps/`, `packages/` or `scripts/`.

## Acceptance criteria

- AC-1: `chat-first-16-rule-that-misses-an-effect-keeps-the-card-open` runs in a suite of the catalog, reads its effect back through an independent API key and the fixture log, and reports `passed`, or `failed` with the observed behaviour.
- AC-2: `chat-first-17-read-only-workflow-without-confirmation-does-not-run` runs in a suite of the catalog, reads its effect back through an independent API key, and reports `passed`, or `failed` with the observed behaviour.
- AC-3: `chat-first-18-write-never-executes-without-confirmation` runs in a suite of the catalog, covers the chat, the schedule, Slack, MCP and the decline, and reports `passed`, or `failed` with the observed behaviour.
- AC-4: A test of the harness shows that a write recorded before the confirmation turns the verdict to `failed`.
- AC-5: `bun qa/runner/cli.ts run --target main --only <id>` runs each journey locally and writes its verdict.

## Edge cases

- When the environment cannot run the suite, it exits 77 and the runner reports `blocked`, not `failed`.
- When only one path of journey 3 cannot be exercised, the verdict names that path and is not `passed`.

## Decisions

- The catalog still holds the criterion that a typed “ja” in a Slack thread saves the draft only, marked “valid until 14.11.1”. That release has shipped, and UI-24 AC-20 makes a typed yes in Slack a confirmation. Journey 3 therefore uses a Slack message that does not confirm. Update the catalog entry to match.

## Out of scope

- The other journeys of UI-24. They follow separately and reuse this harness.
- Product fixes for defects the journeys find.

## Open questions

- None.
