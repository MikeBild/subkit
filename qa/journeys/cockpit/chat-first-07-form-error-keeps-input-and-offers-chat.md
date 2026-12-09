# chat-first-07-form-error-keeps-input-and-offers-chat

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Recover from an invalid form entry  
**Who:** Workspace owner on a fresh SubKit with the mock LLM  
**Given:** A saved workflow.  
**When:** Enter an invalid value in the form and save.  
**Read back through:** Cockpit and independent HTTP readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The error names the field and the reason
2. The entered value is kept
3. Nothing is saved
