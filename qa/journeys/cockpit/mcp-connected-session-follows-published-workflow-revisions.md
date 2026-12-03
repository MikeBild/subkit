# mcp-connected-session-follows-published-workflow-revisions

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Veröffentlichte Workflow-Revision in derselben MCP-Sitzung sehen und ausführen  
**Who:** MCP-Operator und Cockpit-Leser  
**Given:** Bestehende lokale MCP-Sitzung mit expliziter Listenaktualisierung und synthetischem Workflow. Cache eines externen Clients nicht geprüft.  
**When:** Vor und nach Freigaben suchen und tools/list lesen; beide Aufrufe mit MCP und Cockpit-Historie unabhängig prüfen.  
**Read back through:** MCP Streamable HTTP, unabhängiger Listenabruf und Cockpit-Historie  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Entwurf bleibt unsichtbar oder ändert die aktive Tool-Schnittstelle nicht. Nach Freigabe zeigt dieselbe Sitzung das veröffentlichte Schema. Beide Ergebnisse bleiben ihren Versionen zugeordnet.

Harness: [`qa/exploratory/mcp-published-workflow/journey.mjs`](../../../qa/exploratory/mcp-published-workflow/journey.mjs)
