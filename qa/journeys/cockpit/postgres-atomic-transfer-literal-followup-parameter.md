# postgres-atomic-transfer-literal-followup-parameter

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Eine Umbuchung aus Soll und Haben gemeinsam ausführen  
**Who:** Integrationsbetreiber  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Ausgeliefertes Transferrezept über Cockpit Run once freigeben und das Kontobuch über neue psql-Verbindungen lesen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `postgres-recipes`

**Then (acceptance criteria):**

1. 125 Cent von Konto 1 auf 2 übertragen. Beide Buchungen müssen gemeinsam wirksam werden. Das dritte Konto bleibt unverändert.

Harness: [`qa/exploratory/recipes-postgres/journey.mjs`](../../../qa/exploratory/recipes-postgres/journey.mjs)
