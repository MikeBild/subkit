# shopify-identify-correct-store

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Ähnlich benannte Shopify-Shops eindeutig unterscheiden  
**Who:** Integrationsbetreiber  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Veröffentlichte Shop-Abfrage mit beiden getrennten synthetischen Store-Bindings ausführen und gespeicherte Schritte lesen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `shopify-recipes`

**Then (acceptance criteria):**

1. Jeder Store liefert eigene Identität und erwartet seine getrennte Zugangskonfiguration.

Harness: [`qa/exploratory/recipes-shopify/journey.mjs`](../../../qa/exploratory/recipes-shopify/journey.mjs)
