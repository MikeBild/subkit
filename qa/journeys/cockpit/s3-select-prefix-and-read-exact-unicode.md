# s3-select-prefix-and-read-exact-unicode

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Gezielt den richtigen Bericht lesen  
**Who:** Integrationsbetreiber  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Gebundene LIST- und GET-Rezepte ausführen und UTF-8-Inhalt über den unabhängigen SigV4-Client prüfen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `s3-recipes`

**Then (acceptance criteria):**

1. Nur der ausgewählte West-Bericht erscheint und die Originalbytes bleiben unverändert.

Harness: [`qa/exploratory/recipes-s3/journey.mjs`](../../../qa/exploratory/recipes-s3/journey.mjs)
