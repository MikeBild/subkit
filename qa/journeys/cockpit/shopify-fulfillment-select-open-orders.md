# shopify-fulfillment-select-open-orders

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Nur tatsächlich offene Bestellungen für die Abwicklung auswählen  
**Who:** Integrationsbetreiber  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Freigegebene Open Orders Vorlage ausführen und Abfrageparameter sowie gespeichertes Ergebnis prüfen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `shopify-recipes`

**Then (acceptance criteria):**

1. GET fordert status=open, limit=50 an. Geschlossene und stornierte Vergleichsaufträge bleiben ausgeschlossen.

Harness: [`qa/exploratory/recipes-shopify/journey.mjs`](../../../qa/exploratory/recipes-shopify/journey.mjs)
