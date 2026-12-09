# chat-transcript-order-matches-time-live-and-after-reload

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Read a conversation in the order it happened  
**Who:** Workspace member  
**Given:** SubKit Cloud or a fresh SubKit with the mock LLM, signed in to the Cockpit as workspace owner. A conversation with user messages, assistant text, a card (sign-in, approval or choice) and assistant text after the card in the same turn.  
**When:** Watch the turn live, then reload the page.  
**Read back through:** Cockpit and independent HTTP readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Every message and card appears in created_at order, user messages included
2. A card appears directly after the assistant text that introduced it and before text written after it
3. Live view and reloaded view show the same sequence with no duplicates and no missing item
