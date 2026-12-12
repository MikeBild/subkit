# UI-12: Approval claim window of 60 minutes (F072)

An approved tool call stays runnable for 60 minutes after the approval. Before the fix, granting an approval shortened the window to 10 minutes and the run failed with `confirmation_expired`.

Target: Chat

## User stories

- As a workspace member I want an approval I gave a few minutes ago to still run its call, so that I do not have to approve twice.

## Acceptance criteria

- AC-1: A call approved 15 minutes ago still runs and returns no "confirmation_expired". Proof: test apps/engine/src/tools/approval-claim-window.int.test.ts#an approval granted a quarter of an hour ago still runs the call it approved
- AC-2: After an approval is granted, the request shows an expiry at least as late as before the grant. Proof: test apps/engine/src/tools/approval-claim-window.int.test.ts#granting an approval does not shorten the time the request was valid for

## Edge cases

- A call approved more than 60 minutes ago returns its own expiry code.
- A card that expired unanswered offers "Ask again" (German UI "Neu anfragen") and changes nothing; see UI-24.

## Out of scope

- Changing the TTL of approval requests that were never granted.
- The validity of the grant itself: the confirmation at the final run is valid until revoked.

## Open questions

- None.
