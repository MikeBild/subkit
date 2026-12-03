# postgres-exactly-one-mismatch-commits

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Bei mehrdeutiger Bestellung keine Statusänderung buchen  
**Who:** Integrationsbetreiber  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Unverändertes Rezept mit einer mehrdeutigen Bestell-ID über Cockpit Run once bestätigen und alle Zeilen unabhängig erneut lesen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `postgres-recipes`

**Then (acceptance criteria):**

1. Bei mehr als einem Treffer meldet das Rezept expected_row_count_mismatch. Beide Treffer und der Kontrollsatz behalten ihren vorherigen Status.

Harness: [`qa/exploratory/recipes-postgres/journey.mjs`](../../../qa/exploratory/recipes-postgres/journey.mjs)
