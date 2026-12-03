# airtable-inventory-find-all-reorder-pages

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Alle nachzubestellenden Artikel über mehrere Seiten finden  
**Who:** Inventarverwalter  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Gebundenen Formelfilter ausführen und IDs sowie Offset gegen den Empfänger vergleichen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `airtable-inventory`

**Then (acceptance criteria):**

1. Der Filter gilt auf jeder Seite. Alle passenden IDs erscheinen genau einmal in Anbieterreihenfolge.

Harness: [`qa/airtable/journey.mjs`](../../../qa/airtable/journey.mjs)
