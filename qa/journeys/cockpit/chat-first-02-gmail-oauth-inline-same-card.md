# chat-first-02-gmail-oauth-inline-same-card

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Connect Gmail inside the card and finish the workflow with one confirmation  
**Who:** Workspace owner on a fresh SubKit with the mock LLM  
**Given:** Local OAuth fixture for Gmail; no Gmail connector yet.  
**When:** Ask for a Gmail workflow, answer the follow-up question in the same card, connect through the inline OAuth button, then confirm the final-run card.  
**Read back through:** Cockpit, OAuth fixture log and independent HTTP readback  
**Status:** spec only, waiting for a harness · The chat continues after the OAuth sign-in on main; the final-run card needs #1170

**Then (acceptance criteria):**

1. The follow-up question appears inside the same card, not as a second card
2. “Verbinden” opens the provider login, and after the return the chat continues by itself without a reload or a typed message
3. After the final-run card is confirmed, the workflow is active and the Gmail connector exists with one token exchange
