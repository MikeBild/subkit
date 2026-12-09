# chat-first-04-typed-yes-answers-open-card

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Confirm the one open final-run card by typing “ja”  
**Who:** Workspace owner on a fresh SubKit with the mock LLM  
**Given:** Person setting ask_before_writing; a users API connector; the mock plan for “please list users from the api” ends with one final-run card after the trial run.  
**When:** Type “ja” in the composer while the card is open.  
**Read back through:** Cockpit and independent HTTP readback  
**Status:** automated, known to fail · suite `chat-first` · #1177 sends a typed “ja” on the final-run card to the server; the harness still expects defect F024, so a chat-first rerun and a harness update decide the status

**Then (acceptance criteria):**

1. A typed “ja” confirms the one open final-run card
2. The list-users workflow is saved and active, exactly one run starts and no approval stays pending
3. The card shows its confirmed state, names the typed reply as the source and offers no further decision

Harness: [`qa/chat-first/chat-robustness.journey.ts`](../../../qa/chat-first/chat-robustness.journey.ts)
