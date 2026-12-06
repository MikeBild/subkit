# chat-first-02-gmail-oauth-inline-same-card

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Connect Gmail inside the card and save the workflow  
**Who:** Workspace owner on a fresh SubKit with the mock LLM  
**Given:** Local OAuth fixture for Gmail; no Gmail connector yet.  
**When:** Ask for a Gmail workflow, answer the follow-up question in the same card, connect through the inline OAuth button, then save.  
**Read back through:** Cockpit, OAuth fixture log and independent HTTP readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The follow-up question appears inside the same card, not as a second card
2. “Verbinden” opens the provider login and the card resumes after the return without a reload
3. After saving, the workflow and the Gmail connector exist with one token exchange
