# recipe-github-retrieve-open-issues

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Offene GitHub-Issues per veröffentlichtem Rezept abrufen  
**Who:** Workflow-Operator  
**Given:** Veröffentlichte Definition und realer Engine-Ablauf mit isoliertem HTTP-Anbieter-Fixture.  
**When:** Katalogdefinition speichern, freigeben und ausführen.  
**Read back through:** Release-Katalog und HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Abruf liefert nur offene Issues des angegebenen Repositorys.

Harness: [`qa/exploratory/recipes-tickets/journey.mjs`](../../../qa/exploratory/recipes-tickets/journey.mjs)
