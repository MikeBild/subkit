# UI-13: Chat-first journeys with Playwright Test

The 19 chat-first journeys of the plan, each with a main path and an error path, are in `qa/journeys/catalog.json`. The automated ones run as `@playwright/test` specs against a real engine with the mock LLM, write one receipt per journey, and run per tier.

Target: Principles; Chat; Support from the chat

## User stories

- As a SubKit maintainer I want each chat-first journey to run against a real engine and report a verdict, so that a broken flow opens an issue with evidence.
- As a factory job I want to run only the smoke journeys for a change, so that a check takes minutes instead of hours.

## Acceptance criteria

- AC-1: The receipt of a passing Playwright journey lists its steps and contains only evidence paths inside the evidence directory. Proof: test qa/runner/core/playwright-receipt.test.ts#a passing journey keeps its steps and only evidence inside the evidence directory
- AC-2: The receipt of a failing journey shows the failed step and the known defect. Proof: test qa/runner/core/playwright-receipt.test.ts#a failing journey reports the failed step and the known defect
- AC-3: A known-failing journey that stops before its defect step is reported as "blocked". Proof: test qa/runner/core/playwright-receipt.test.ts#a known-failing journey that stops before its defect step is blocked
- AC-4: A known defect that no longer reproduces is reported as "passed" with a note to mark the journey automated. Proof: test qa/runner/core/playwright-receipt.test.ts#a known defect that no longer reproduces passes with a note
- AC-5: `run --tier smoke` selects only the runnable journeys tagged "smoke". Proof: test qa/runner/core/tier.test.ts#smoke selects only smoke journeys
- AC-6: `run --tier regression` selects the smoke and regression journeys, and an untagged journey counts as "full". Proof: test qa/runner/core/tier.test.ts#each tier includes the lower tiers
- AC-7: A tier without a runnable journey exits with an error that names the tier. Proof: test qa/runner/core/tier.test.ts#a tier without runnable journeys is an error
- AC-8: The offline feedback journey runs in the "chat-first" suite with tier "smoke". Proof: journey chat-first-13-offline-feedback-queues-and-sends

## Edge cases

- A platform without committed screenshot baselines records "no baseline yet" in the step instead of failing.
- A serious or critical axe finding fails the step unless it is listed in `qa/chat-first/axe-known.json`.

## Out of scope

- Automating the spec-only chat-first journeys; each follows with its page in UI-16 to UI-23, and journeys 14 to 19 follow with the approval model in UI-24.

## Open questions

- None.
