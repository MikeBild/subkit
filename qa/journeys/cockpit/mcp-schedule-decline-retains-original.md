# mcp-schedule-decline-retains-original

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Decline a proposed schedule change and verify it never takes effect  
**Who:** Workflow operator  
**Given:** Isolated release engine, synthetic user and future dev schedule, no schedule firing.  
**When:** Propose a cadence change over MCP, decline in the portal, reopen in a fresh session, and independently read the schedule and audit.  
**Read back through:** Released MCP, Cockpit approval portal, public schedules and audit HTTP APIs  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Die abgelehnte Änderung bleibt nach erneutem Öffnen als abgelehnt sichtbar. Der Zeitplan behält seine Werte. Das Audit enthält Antrag und Ablehnung ohne erteilte Freigabe oder Änderung des Zeitplans.
