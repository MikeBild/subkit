# chat-first-14-final-run-card-saves-turns-on-and-runs-in-one-click

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Finish a new workflow with exactly one click on the final-run card  
**Who:** Workspace owner on a fresh SubKit with the mock LLM  
**Given:** Fresh workspace, a users API connector and a write fixture; the mock plan prepares a workflow that reads users and posts one summary to the fixture. No workspace approval rule exists.  
**When:** Ask for the workflow, let SubKit prepare it without answering anything, then click “Save and run now” on the final-run card.  
**Read back through:** Cockpit, write fixture log and independent HTTP readback  
**Status:** spec only, waiting for a harness · Needs #1170 (final-run card and approval_source)

**Then (acceptance criteria):**

1. Before the final-run card no card or question asks the person anything, and the draft is already saved as an inactive version
2. The count of human interactions from the request to the result card equals 1: one click on “Save and run now”
3. After the click the workflow is active in production, its authority has no end date, exactly one execution exists and the fixture receives exactly one write
4. The chat continues without a typed message and shows a result card with the output of the run
5. The audit entry of the grant records approval_source click
