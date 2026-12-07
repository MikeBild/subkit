# UI-9: A run requested with the approval starts (F042)

When the person approves a workflow and asks for a run in the same step, the run starts. When it cannot start, the card names the cause instead of a silent `blocked`.

Target: Chat

## User stories

- As a workspace member I want the run I asked for together with the approval to start, so that I see a result right away.

## Acceptance criteria

- AC-1: A run requested with the approval of the reviewed version returns the state "queued". Proof: test apps/engine/src/conversations/live-test-after-approval.integration.test.ts#a run requested with the approval of the reviewed version starts
- AC-2: A run requested with the approval is queued after adopted bounds created a newer version. Proof: test apps/engine/src/conversations/live-test-after-approval.integration.test.ts#a run requested with the approval starts after adopted bounds created a newer version
- AC-3: An earlier save-only wish does not block the run the person later requests with the approval; the run is queued. Proof: test apps/engine/src/conversations/live-test-after-approval.integration.test.ts#an earlier save-only wish does not block the run
- AC-4: A manual-start preference does not block the requested run, which returns the state "queued". Proof: test apps/engine/src/conversations/live-test-after-approval.integration.test.ts#a manual-start preference is not read as a ban on the requested run
- AC-5: A run that cannot start returns state "blocked" together with its cause. Proof: test apps/engine/src/conversations/live-test-after-approval.integration.test.ts#a blocked run names its cause

## Edge cases

- An approval without a run request saves the workflow and starts no run.

## Out of scope

- Showing the run result as a table; see UI-19.

## Open questions

- None.
