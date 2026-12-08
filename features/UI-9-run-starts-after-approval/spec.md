# UI-9: A run requested with the approval starts (F042)

The main action of the final-run card saves the workflow, turns it on and runs it once, so the confirmation and the run are one step. The run starts; when it cannot start, the card names the cause instead of a silent `blocked`.

Target: Chat

## User stories

- As a workspace member I want the run that comes with my confirmation to start, so that I see a result right away.

## Acceptance criteria

- AC-1: A run requested with the approval of the reviewed version returns the state "queued". Proof: test apps/engine/src/conversations/live-test-after-approval.integration.test.ts#a run requested with the approval of the reviewed version starts
- AC-2: A run requested with the approval is queued even when the approval created a newer version. Proof: test apps/engine/src/conversations/live-test-after-approval.integration.test.ts#a run requested with the approval starts after adopted bounds created a newer version
- AC-3: An earlier save-only wish does not block the run the person later requests with the approval; the run is queued. Proof: test apps/engine/src/conversations/live-test-after-approval.integration.test.ts#an earlier save-only wish does not block the run
- AC-4: A manual-start preference does not block the requested run, which returns the state "queued". Proof: test apps/engine/src/conversations/live-test-after-approval.integration.test.ts#a manual-start preference is not read as a ban on the requested run
- AC-5: A run that cannot start returns state "blocked" together with its cause. Proof: test apps/engine/src/conversations/live-test-after-approval.integration.test.ts#a blocked run names its cause

## Edge cases

- Only "Only save" (or a typed "nur speichern") saves without a run; the main action of the final-run card always runs once (#1170).
- After "Turn on in production" no second run card appears, and the grant covers the scheduled runs; target 14.11.1, see UI-24.

## Out of scope

- Showing the run result as a table; see UI-19.

## Open questions

- None.
