# chat-first-09-settings-role-models-reconnect-revoke

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Adjust AI roles, a connector and an approval rule  
**Who:** Workspace owner on a fresh SubKit with the mock LLM  
**Given:** Two AI connections with models of different capabilities, an OAuth connector with an expired token, one approval rule.  
**When:** Assign a model to an AI role, reconnect the connector, revoke the approval rule.  
**Read back through:** Cockpit and independent HTTP readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The model select for a role lists only models with the matching capability, grouped by type
2. “Neu anmelden” renews the connector login
3. The revoked approval rule no longer applies to the next run
