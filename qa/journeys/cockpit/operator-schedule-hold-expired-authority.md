# operator-schedule-hold-expired-authority

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Zeitplan bei abgelaufener Freigabe halten  
**Who:** Zeitplan- und Workspace-Betreiber  
**Given:** Reale Uhr und Release-Engine, Dev-Transform ohne externe Wirkung, kurzlebige synthetische Schlüssel.  
**When:** Durch ablaufende Dev-Freigabe fällig werden lassen und separat neu freigeben.  
**Read back through:** HTTP, Cockpit, CLI und MCP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Kein Start unter abgelaufener Freigabe; nach neuer Zustimmung genau eine verknüpfte Ausführung.

Harness: [`qa/exploratory/schedule-auto-pause/journey.mjs`](../../../qa/exploratory/schedule-auto-pause/journey.mjs)
