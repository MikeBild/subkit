# operator-rotate-scoped-cli-mcp-key

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Scoped Schlüssel über CLI und MCP rotieren  
**Who:** Zeitplan- und Workspace-Betreiber  
**Given:** Reale Uhr und Release-Engine, Dev-Transform ohne externe Wirkung, kurzlebige synthetische Schlüssel.  
**When:** Ersatz mit Leserechten ausstellen, alten Key widerrufen und beide mit frischen Clients prüfen.  
**Read back through:** HTTP, Cockpit, CLI und MCP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Alter Key verliert Zugriff; Ersatz arbeitet mit denselben begrenzten Rechten.

Harness: [`qa/exploratory/schedule-auto-pause/scoped-key.mjs`](../../../qa/exploratory/schedule-auto-pause/scoped-key.mjs)
