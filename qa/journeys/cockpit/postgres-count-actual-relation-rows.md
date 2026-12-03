# postgres-count-actual-relation-rows

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Tatsächlichen Tabellenbestand für einen Mengenabgleich ermitteln  
**Who:** Integrationsbetreiber  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Ausgeliefertes Rezept für eine befüllte und eine leere Tabelle über Cockpit Run once freigeben und beide Werte gegen psql prüfen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `postgres-operations`

**Then (acceptance criteria):**

1. Für events werden 2250 Zeilen und für empty_events 0 Zeilen angezeigt.

Harness: [`qa/exploratory/recipes-postgres/journey.mjs`](../../../qa/exploratory/recipes-postgres/journey.mjs)
