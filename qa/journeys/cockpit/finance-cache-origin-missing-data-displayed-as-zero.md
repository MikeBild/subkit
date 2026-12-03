# finance-cache-origin-missing-data-displayed-as-zero

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Fehlende Cache-Daten von gemeldeter Null unterscheiden  
**Who:** Finance-Administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Cache-Anteile pro Ursprung vergleichen, nachdem der Workflow keine Cache-Details und ein Chat explizit null meldete.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `usage-investigation`

**Then (acceptance criteria):**

1. Workflow ohne Messung zeigt No data. Ein gemeldeter Nullwert zählt als Messung.

Harness: [`qa/usage-investigation/journey.mjs`](../../../qa/usage-investigation/journey.mjs)
