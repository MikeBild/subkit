# operator-schedule-auto-pause-after-repeated-failure

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Zeitplan nach Fehlerstreak pausieren und kontrolliert wieder aufnehmen  
**Who:** Zeitplan- und Workspace-Betreiber  
**Given:** Reale Uhr und Release-Engine, Dev-Transform ohne externe Wirkung, kurzlebige synthetische Schlüssel.  
**When:** Fünf gleichartige Fehler abwarten, pausierten Termin prüfen, Eingabe beheben und bewusst fortsetzen.  
**Read back through:** HTTP, Cockpit, CLI und MCP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Backoff, automatische Pause und keinerlei weiterer Start bis zur Freigabe; danach ein neuer verknüpfter Erfolg.

Harness: [`qa/exploratory/schedule-auto-pause/journey.mjs`](../../../qa/exploratory/schedule-auto-pause/journey.mjs)
