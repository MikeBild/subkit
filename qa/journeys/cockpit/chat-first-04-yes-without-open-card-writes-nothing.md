# chat-first-04-yes-without-open-card-writes-nothing

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Typing “ja” without an open card is no confirmation  
**Who:** Workspace owner on a fresh SubKit with the mock LLM  
**Given:** The card of the list-users conversation was approved and the draft saved.  
**When:** Type “ja” again.  
**Read back through:** Cockpit and independent HTTP readback  
**Status:** automated · suite `chat-first`

**Then (acceptance criteria):**

1. A reply arrives for the typed “ja”
2. The saved workflow and its draft version are unchanged
3. No new approval is pending

Harness: [`qa/chat-first/chat-robustness.journey.ts`](../../../qa/chat-first/chat-robustness.journey.ts)
