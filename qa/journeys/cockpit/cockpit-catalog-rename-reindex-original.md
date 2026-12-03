# cockpit-catalog-rename-reindex-original

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Umbenannten Workflow erneut im Katalog finden  
**Who:** Katalog-Mitglied und Kurator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Northbound in Eastbound umbenennen und beide Titel frisch suchen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `catalog-discovery`

**Then (acceptance criteria):**

1. Neuer Titel findet denselben Workflow und der alte Titel liefert keinen Treffer.

Harness: [`qa/catalog-discovery/journey.mjs`](../../../qa/catalog-discovery/journey.mjs)
