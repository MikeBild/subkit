# recipe-sendgrid-deliver-one-transactional-email

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Transaktionale E-Mail an ausgewählten Empfänger senden  
**Who:** Workflow-Operator  
**Given:** Ausgelieferte Engine mit isolierten Provider-Fixtures. Keine externe Zustellung oder realen Konten.  
**When:** Ausgeliefertes SendGrid-Rezept mit festem Empfänger und Nachricht ausführen.  
**Read back through:** Katalog / CLI / HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Genau eine Nachricht mit erwarteten Empfänger-, Absender- und Textfeldern.

Harness: [`qa/exploratory/recipes-communications/run.mjs`](../../../qa/exploratory/recipes-communications/run.mjs)
