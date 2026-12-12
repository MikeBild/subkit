# chat-first-14-expired-final-run-card-asks-again

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Pick up an expired final-run card without losing the prepared workflow  
**Who:** Workspace owner on a fresh SubKit with the mock LLM  
**Given:** A final-run card that nobody answered before its deadline.  
**When:** Open the conversation and click “Ask again” (German UI: “Neu anfragen”) on the expired card.  
**Read back through:** Cockpit and independent HTTP readback  
**Status:** spec only, waiting for a harness · The Ask again card is on main; the final-run card needs #1170

**Then (acceptance criteria):**

1. The expired card shows the state expired, says that nothing was changed and offers “Ask again”
2. Before the click no authority and no execution exist for the prepared workflow
3. The click sends one message, and the next turn shows a fresh final-run card
