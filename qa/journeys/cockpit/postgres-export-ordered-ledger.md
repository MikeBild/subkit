# postgres-export-ordered-ledger

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Vollständiges Ledger als sortiertes JSON exportieren  
**Who:** Integrationsbetreiber  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Das ausgelieferte Cursor-Rezept über Cockpit Run once ausführen, das gespeicherte Artefakt öffnen und mit unabhängig sortiertem psql-Ergebnis vergleichen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `postgres-recipes`

**Then (acceptance criteria):**

1. Alle 2250 Zeilen erscheinen genau einmal und in derselben Zeitreihenfolge über die 1000-Zeilen-Grenze hinweg.

Harness: [`qa/exploratory/recipes-postgres/journey.mjs`](../../../qa/exploratory/recipes-postgres/journey.mjs)
