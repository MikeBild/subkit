# chat-first-04-double-click-has-one-effect

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A double click saves exactly once  
**Who:** Workspace owner on a fresh SubKit with the mock LLM  
**Given:** The list-users card is open.  
**When:** Open “Review” and double-click “Save draft”.  
**Read back through:** Cockpit, browser network and independent HTTP readback  
**Status:** automated, known to fail · suite `chat-first` · F006: “Save draft” ends in the stale-review message (reviewWorkflow.stale) and saves nothing

**Then (acceptance criteria):**

1. Exactly one list-users workflow exists after the double click
2. No review write answers 4xx or 5xx and no error text appears
3. No approval stays pending

Harness: [`qa/chat-first/chat-robustness.journey.ts`](../../../qa/chat-first/chat-robustness.journey.ts)
