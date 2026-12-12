# chat-first-16-workspace-rule-confirms-the-final-run

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Let a workspace approval rule confirm the final run without a click  
**Who:** Workspace owner on a fresh SubKit with the mock LLM  
**Given:** Fresh workspace, a users API connector and a write fixture; the mock plan prepares a workflow that reads users and posts one summary to the fixture. An admin set a workspace approval rule that covers every effect of the workflow: its reads and its write to the fixture.  
**When:** Ask for the workflow and wait.  
**Read back through:** Cockpit, write fixture log and independent HTTP readback  
**Status:** spec only, waiting for a harness · Rules take effect on main (#1168); confirming the final-run card by rule needs #1170

**Then (acceptance criteria):**

1. The count of human interactions from the request to the result card equals 0
2. The card says it was confirmed by the rule and shows the name of the rule
3. The audit records approval_source rule with the rule ids and the rule revision
4. The fixture receives exactly one write
