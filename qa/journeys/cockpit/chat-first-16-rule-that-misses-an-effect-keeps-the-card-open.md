# chat-first-16-rule-that-misses-an-effect-keeps-the-card-open

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A workspace rule that does not cover every effect leaves the confirmation to the person  
**Who:** Workspace owner on a fresh SubKit with the mock LLM  
**Given:** Fresh workspace, a users API connector and a write fixture; the mock plan prepares a workflow that reads users and posts one summary to the fixture. The only workspace approval rule covers the reads, not the write to the fixture.  
**When:** Ask for the workflow, wait for the final-run card, then click “Save and run now”.  
**Read back through:** Cockpit, write fixture log and independent HTTP readback  
**Status:** automated · suite `launcher-qa14521-final-run`

**Then (acceptance criteria):**

1. The final-run card stays open and does not say it was confirmed by a rule
2. Before the click no authority and no execution exist, and the fixture receives no request
3. The click confirms the card, and the audit records approval_source click

Harness: [`qa/cockpit/qa14521/journey.mjs`](../../../qa/cockpit/qa14521/journey.mjs)
