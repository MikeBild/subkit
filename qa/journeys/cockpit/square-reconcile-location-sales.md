# square-reconcile-location-sales

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Umsätze den richtigen Square-Standorten zuordnen  
**Who:** Integrationsbetreiber  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Standorte und Verkäufe aus dem freigegebenen Rezept vergleichen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Umsatz und Bestellungen lassen sich den passenden Standort-IDs zuordnen.

Harness: [`qa/exploratory/recipes-square/merchant.mjs`](../../../qa/exploratory/recipes-square/merchant.mjs)
