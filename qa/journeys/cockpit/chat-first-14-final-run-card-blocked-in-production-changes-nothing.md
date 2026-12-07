# chat-first-14-final-run-card-blocked-in-production-changes-nothing

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** See why production is not possible yet, with nothing turned on or run  
**Who:** Workspace owner on a fresh SubKit with the mock LLM  
**Given:** Fresh workspace, a users API connector and a write fixture; the mock plan prepares a workflow that reads users and posts one summary to the fixture. The connector has no sign-in in production.  
**When:** Wait for the final-run card and read it.  
**Read back through:** Cockpit, write fixture log and independent HTTP readback  
**Status:** spec only, waiting for a harness · Needs #1170 (final-run card)

**Then (acceptance criteria):**

1. The card names the blocking connector and the reason in plain words, never a raw code
2. No authority and no execution exist, and the fixture receives no request
3. After the production sign-in is fixed, the same card is confirmed with one click
