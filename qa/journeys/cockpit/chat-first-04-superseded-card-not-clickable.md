# chat-first-04-superseded-card-not-clickable

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A replaced card cannot be clicked  
**Who:** Workspace owner on a fresh SubKit with the mock LLM  
**Given:** A conversation where a newer question replaced an open card.  
**When:** Click the action of the older card.  
**Read back through:** Cockpit, browser network and independent HTTP readback  
**Status:** spec only, waiting for a harness · F019: waits for server-side card state (plan phase C, P1)

**Then (acceptance criteria):**

1. The superseded card is visibly grey and names the card that replaced it
2. Its buttons are disabled and a click sends no request
3. Only the open card accepts a decision
