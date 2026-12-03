# reject-duplicate-inventory-before-publishing-reconciled-report

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Doppelte Bestands-ID ohne Teilbericht ablehnen  
**Who:** Warehouse reporting approver  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Freigegebene Release-Version ausführen und gespeichertes Ergebnis im unabhängigen Lesekonto prüfen.  
**Read back through:** Release-Workflow, Cockpit-Freigabe und getrennte HTTP-Lesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Doppelter Schlüssel erzeugt keinen veröffentlichten Teilbericht. Korrigierte Bestandsdaten ergeben eine neue, vollständige Differenz.

Harness: [`qa/business-data/additional-goals.mjs`](../../../qa/business-data/additional-goals.mjs)
