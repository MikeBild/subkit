# category-curator-reject-invalid-or-stale-edit

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Katalog vor ungültigen oder veralteten Änderungen schützen  
**Who:** Katalog-Kurator  
**Given:** Isolierter Katalog mit realen Workflows, Connectors und aufgenommenen Inbox-Einträgen.  
**When:** Ungültigen Namen und Änderung mit veraltetem Revisionsstand versuchen.  
**Read back through:** CLI und HTTP  
**Status:** automated · suite `categories`

**Then (acceptance criteria):**

1. Beide Änderungen werden abgelehnt, Objekt- und Katalogdaten bleiben gleich.

Harness: [`qa/exploratory/categories/cases.mjs`](../../../qa/exploratory/categories/cases.mjs)
