# QA-14516: Automate 4 cockpit journeys

## Summary

Turn 4 specified cockpit journeys into automated journeys that the nightly runner executes. Each journey already has its acceptance criteria in `qa/journeys/cockpit/<journey>.md`.

## User stories

- As a SubKit maintainer I want the cockpit journeys below to run every night, so that a regression on that surface opens a found-by-qa issue with evidence.

## Journeys

### 1. `chat-first-draft-saved-automatically-before-final-run`

- Who: Workspace member
- Given: Fresh SubKit with the built-in mock LLM, signed in to the Cockpit; the ask-before-writing setting is off.
- When: Ask the chat for a workflow and wait for the final-run card without clicking anything.
- Read back through: Cockpit and independent HTTP readback
- Then:
  - The draft appears in Workflows as an inactive version before any click
  - No execution exists and the workflow is not turned on before the final-run card is confirmed
  - No separate draft-save card appears; the final-run card is the only open card

### 2. `chat-web-watcher-tesla-financing-scheduled-in-three-turns`

- Who: Workflow author
- Given: Fresh SubKit signed in to the Cockpit, an OpenAI AI connection that offers web search and a Gmail connector backed by a synthetic mailbox.
- When: Ask the chat: "Daily at 09:00: Does Tesla Germany offer 0% financing on a new Model Y? If so, email me at watcher@example.com." Answer at most two follow-up turns and confirm the final-run card.
- Read back through: Cockpit chat and independent HTTP readback
- Then:
  - The saved workflow has a schedule trigger at 09:00 and is reached in at most 3 user turns
  - The definition combines web_search, a filter transform, notify_once and the Gmail send as commit_after, with empty_result_ok true
  - The chat asks for no endpoint or response contract of the AI or Gmail connector

### 3. `chat-web-watcher-hymer-listings-scheduled-in-three-turns`

- Who: Workflow author
- Given: Fresh SubKit signed in to the Cockpit, an Anthropic AI connection that offers web search and a Gmail connector backed by a synthetic mailbox.
- When: Ask the chat: "Daily at 08:00: Find newly listed used Hymer ML-T 570/580 vehicles at dealers within 150 km of Berlin, with a score of at least 90, and email me the links." Answer at most two follow-up turns and confirm the final-run card.
- Read back through: Cockpit chat and independent HTTP readback
- Then:
  - The saved workflow has a schedule trigger at 08:00 and is reached in at most 3 user turns
  - The definition keeps only hits with a score of at least 90 and keys notify_once on the listing URL
  - A second run with the same listings sends no mail

### 4. `chat-mcp-declines-task-save-and-retries-with-new-approval`

- Who: Workspace member
- Given: Signed v12.1.6 Engine in Managed Cloud, synthetic workspace and independent HTTP credential.
- When: Decline an assistant's request to save a task, and allow the save only after a new approval.
- Read back through: HTTP MCP authoring, Cockpit approval page and independent task API
- Then:
  - Decline prevents an assistant's pending save_task request from storing any task. A fresh request and browser Allow once permit one task to be stored, with no run started.

## Rules

- Add or extend a harness under `qa/` and register it in `qa/journeys/catalog.json`: set the journey's `status` to `automated`, its `suite` to the suite name and list the id in that suite's `cases`.
- A suite follows the journey contract in `qa/runner/README.md`: it starts SubKit from `qa/coverage/release-pin.json`, isolates its Compose project, writes a receipt with one verdict per journey and tears everything down.
- Expected behaviour comes from the criteria above and the SubKit documentation, never from the current implementation.
- When SubKit violates a criterion, keep the journey, set `status` to `known-failing` and describe the defect in `reason`. Never weaken a criterion to make a journey pass.
- Regenerate `qa/journeys/**/*.md` with `bun qa/runner/cli.ts specs` and keep `bun test qa/runner` green.
- Write every new or changed journey text in English.
- Do not change product code under `apps/`, `packages/` or `scripts/`.

## Acceptance criteria

- AC-1: `chat-first-draft-saved-automatically-before-final-run` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-2: `chat-web-watcher-tesla-financing-scheduled-in-three-turns` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-3: `chat-web-watcher-hymer-listings-scheduled-in-three-turns` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-4: `chat-mcp-declines-task-save-and-retries-with-new-approval` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-5: `bun qa/runner/cli.ts run --target main --only <id>` runs each journey locally and writes its verdict.

## Edge cases

- When the environment cannot run a suite, the suite exits 77 and the runner reports the journey as `blocked`, not as `failed`.

## Out of scope

- Product fixes for the defects a journey finds; they follow as separate issues labelled `found-by-qa`.

## Open questions

- None.
