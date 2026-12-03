# recipe-slack-revise-same-announcement

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Slack-Ankündigung am selben Beitrag aktualisieren  
**Who:** Workflow-Operator  
**Given:** Ausgelieferte Engine mit isolierten Provider-Fixtures. Keine externe Zustellung oder realen Konten.  
**When:** Ankündigungsrezept starten und abschließende Fassung im Empfänger prüfen.  
**Read back through:** Katalog / CLI / HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Die Aktualisierung trifft dieselbe Nachricht; es bleibt genau ein Beitrag.

Harness: [`qa/exploratory/recipes-communications/run.mjs`](../../../qa/exploratory/recipes-communications/run.mjs)
