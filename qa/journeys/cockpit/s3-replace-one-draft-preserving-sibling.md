# s3-replace-one-draft-preserving-sibling

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Genau einen Arbeitsentwurf ersetzen  
**Who:** Integrationsbetreiber  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** PUT mit festem Entwurfs-Präfix und freigegebener Schreibgrenze ausführen. Gesamten Bucket danach unabhängig lesen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `s3-recipes`

**Then (acceptance criteria):**

1. Nur der ausgewählte Entwurf ändert sich. UTF-8-Inhalt und Medientyp stimmen.

Harness: [`qa/exploratory/recipes-s3/journey.mjs`](../../../qa/exploratory/recipes-s3/journey.mjs)
