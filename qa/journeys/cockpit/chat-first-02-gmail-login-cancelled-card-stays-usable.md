# chat-first-02-gmail-login-cancelled-card-stays-usable

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Keep working when the Gmail login is cancelled  
**Who:** Workspace owner on a fresh SubKit with the mock LLM  
**Given:** Local OAuth fixture answers access_denied.  
**When:** Start the inline Gmail connection and cancel the provider login.  
**Read back through:** Cockpit and independent HTTP readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The card stays open and clickable after the cancelled login
2. The message names the cancellation, not a generic error
3. No credentials are stored
