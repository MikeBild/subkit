# recipe-slack-post-digest-to-selected-room

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Digest in ausgewählten Slack-Raum senden  
**Who:** Workflow-Operator  
**Given:** Ausgelieferte Engine mit isolierten Provider-Fixtures. Keine externe Zustellung oder realen Konten.  
**When:** Ausgeliefertes Rezept mit Digest und eindeutigem Zielraum ausführen.  
**Read back through:** Katalog / CLI / HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Genau eine Nachricht mit unverändertem Inhalt erreicht nur den Zielraum.

Harness: [`qa/exploratory/recipes-communications/run.mjs`](../../../qa/exploratory/recipes-communications/run.mjs)
