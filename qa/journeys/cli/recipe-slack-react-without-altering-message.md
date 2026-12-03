# recipe-slack-react-without-altering-message

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Bestehende Slack-Nachricht mit Reaktion bestätigen  
**Who:** Workflow-Operator  
**Given:** Ausgelieferte Engine mit isolierten Provider-Fixtures. Keine externe Zustellung oder realen Konten.  
**When:** Reaktionsrezept für einen kontrollierten Beitrag ausführen.  
**Read back through:** Katalog / CLI / HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Genau eine Reaktion am gewählten Beitrag, kein neuer Beitrag und keine Textänderung.

Harness: [`qa/exploratory/recipes-communications/run.mjs`](../../../qa/exploratory/recipes-communications/run.mjs)
