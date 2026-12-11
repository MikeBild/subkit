# chat-first-15-typed-yes-confirms-the-single-final-run-card

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Confirm the one open final-run card by typing a short yes  
**Who:** Workspace owner on a fresh SubKit with the mock LLM  
**Given:** Fresh workspace, a users API connector and a write fixture; the mock plan prepares a workflow that reads users and posts one summary to the fixture. Exactly one final-run card is open.  
**When:** Type “ja” in the composer and send it. Repeat in fresh conversations with “yes”, “passt”, “los” and “mach”, then once with “nur speichern”.  
**Read back through:** Cockpit, write fixture log and independent HTTP readback  
**Status:** spec only, waiting for a harness · [#635](https://github.com/MikeBild/subkit/issues/635) · The exploratory harness covers a typed “yes” on release v14.11.0 or later; the other short replies and “nur speichern” wait for a chat-first harness

**Then (acceptance criteria):**

1. Each of “ja”, “yes”, “passt”, “los” and “mach” confirms the one open final-run card without a second question
2. The workflow is active in production with one execution, and the card shows “Confirmed by your reply in the chat.”
3. The audit entry of the grant records approval_source typed
4. A typed “nur speichern”, “only save”, or a bare “speichern” or “save” saves the draft only: nothing is turned on and no run starts

Harness: [`qa/exploratory/slack-chat/chat-typed-approval.mjs`](../../../qa/exploratory/slack-chat/chat-typed-approval.mjs)
