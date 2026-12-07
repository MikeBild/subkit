# chat-first-04-typed-yes-answers-open-card

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Answer the one open card by typing “ja”  
**Who:** Workspace owner on a fresh SubKit with the mock LLM  
**Given:** Person setting ask_before_writing; a users API connector; the mock plan for “please list users from the api” ends with one card “Workflow-Entwurf speichern”.  
**When:** Type “ja” in the composer while the card is open.  
**Read back through:** Cockpit and independent HTTP readback  
**Status:** automated, known to fail · suite `chat-first` · F024/F029: a typed “ja” does not answer the open card; the turn repeats the request to decide in the card

**Then (acceptance criteria):**

1. A typed “ja”, “speichern” or “freigeben” answers the one open card
2. Exactly one list-users draft is saved and no approval stays pending
3. The card shows its fulfilled state and offers no further decision

Harness: [`qa/chat-first/chat-robustness.journey.ts`](../../../qa/chat-first/chat-robustness.journey.ts)
