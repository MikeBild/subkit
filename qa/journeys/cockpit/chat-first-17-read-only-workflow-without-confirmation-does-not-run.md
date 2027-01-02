# chat-first-17-read-only-workflow-without-confirmation-does-not-run

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A read-only workflow whose first run is not confirmed does not run  
**Who:** Workspace owner on a fresh SubKit with the mock LLM  
**Given:** A prepared read-only workflow with a daily schedule; its final-run card is still open.  
**When:** Leave the card open, ask the chat to run the workflow, and let the schedule time pass.  
**Read back through:** Cockpit and independent HTTP readback  
**Status:** automated · suite `launcher-qa14521-final-run`

**Then (acceptance criteria):**

1. No execution exists for the workflow
2. The chat answer points to the open final-run card and opens no second card
3. The schedule shows the workflow as waiting for its first confirmation

Harness: [`qa/cockpit/qa14521/journey.mjs`](../../../qa/cockpit/qa14521/journey.mjs)
