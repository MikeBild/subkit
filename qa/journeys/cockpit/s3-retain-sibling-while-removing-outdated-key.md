# s3-retain-sibling-while-removing-outdated-key

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Genau eine abgelaufene Datei aus dem Archiv entfernen  
**Who:** Integrationsbetreiber  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** DELETE auf den gewählten West-Schlüssel begrenzen und vollständigen Bucket erneut lesen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `s3-recipes`

**Then (acceptance criteria):**

1. Nur die ausgewählte abgelaufene Datei verschwindet. Gleichnamige und sonstige benachbarte Objekte bleiben erhalten.

Harness: [`qa/exploratory/recipes-s3/journey.mjs`](../../../qa/exploratory/recipes-s3/journey.mjs)
