# recipe-jira-retrieve-my-open-issues

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Eigene offene Jira-Issues über mehrere Seiten abrufen  
**Who:** Workflow-Operator  
**Given:** Veröffentlichte Definition, realer Engine-Ablauf und synthetischer Jira-Anbieter.  
**When:** Katalogdefinition speichern, freigeben und ausführen.  
**Read back through:** Release-Katalog und HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Die Abfrage liefert über alle Seiten nur eigene offene Aufgaben.

Harness: [`qa/exploratory/recipes-tickets/journey.mjs`](../../../qa/exploratory/recipes-tickets/journey.mjs)
