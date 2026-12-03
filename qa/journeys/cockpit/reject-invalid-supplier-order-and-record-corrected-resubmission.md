# reject-invalid-supplier-order-and-record-corrected-resubmission

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Ungültige Lieferantenbestellung ablehnen und korrigiert erfassen  
**Who:** Supplier order clerk  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Freigegebene Release-Version ausführen und gespeichertes Ergebnis im unabhängigen Lesekonto prüfen.  
**Read back through:** Release-Workflow, Cockpit-Freigabe und getrennte HTTP-Lesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Fehlende Menge scheitert ohne veröffentlichte Daten. Die korrigierte Bestellung wird unter derselben freigegebenen Version separat erfasst.

Harness: [`qa/business-data/additional-goals.mjs`](../../../qa/business-data/additional-goals.mjs)
