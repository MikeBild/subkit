# UI-7: First save of a reviewed workflow completes (F006)

Saving a reviewed workflow draft from the chat completes on the first attempt. Before the fix, every unknown error became a 409 and the Cockpit showed it as a concurrent change, so the save ended in the stale-review message.

Target: Chat

## User stories

- As a workspace member I want my first save of a reviewed draft to work, so that I do not loop through the review again.

## Acceptance criteria

- AC-1: The first save of a connector-backed draft completes on the first attempt. Proof: test apps/engine/src/http/tests/conversation-workflow-reviews.first-save.test.ts#the first save of a connector-backed draft completes on the first attempt
- AC-2: The first save and activation in the test environment completes on the first attempt. Proof: test apps/engine/src/http/tests/conversation-workflow-reviews.first-save.test.ts#the first save and activation in the test environment completes on the first attempt
- AC-3: A superseded save confirmation returns its own code, not the concurrent-change error. Proof: test apps/engine/src/http/tests/conversation-workflow-reviews.first-save.test.ts#a superseded save confirmation is not reported as a concurrent change
- AC-4: An activation the environment cannot run is rejected as "blocked", not as a concurrent change. Proof: test apps/engine/src/http/tests/conversation-workflow-reviews.first-save.test.ts#activation the environment cannot run is refused as blocked, not as a concurrent change
- AC-5: A save the definition check rejects returns the reason of the check. Proof: test apps/engine/src/http/tests/conversation-workflow-reviews.first-save.test.ts#a save the definition check refuses names the reason instead of reporting a change
- AC-6: The Cockpit shows the "check again" message only for a review that really changed. Proof: test apps/cockpit/src/features/workflows/api/workflow-review-conflict.test.ts#only a review that really changed asks the person to check again
- AC-7: A rejection that another review cannot fix is shown with its reason, not as a concurrent change. Proof: test apps/cockpit/src/features/workflows/api/workflow-review-conflict.test.ts#a refusal that another review cannot fix is not shown as a concurrent change

## Edge cases

- A save after the draft really changed in another tab still shows the stale-review message.
- Before the final run the draft is saved automatically after a green dry run, without a card; this spec covers the save that a confirmation performs.

## Out of scope

- The final-run card that replaces the review dialog and saves, turns on in production and runs once; see UI-14 and UI-24.

## Open questions

- None.
