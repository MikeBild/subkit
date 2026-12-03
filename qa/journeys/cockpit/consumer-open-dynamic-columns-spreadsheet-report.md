# consumer-open-dynamic-columns-spreadsheet-report

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Spaltengeordneten Tabellenbericht als separater Empfänger öffnen  
**Who:** Supplier report consumer  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Freigegebene Release-Version ausführen und gespeichertes Ergebnis im unabhängigen Lesekonto prüfen.  
**Read back through:** Release-Workflow, Cockpit-Freigabe und getrennte HTTP-Lesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Vorgegebene Spalten, mehrzeilige Notiz, Komma, Anführungszeichen und Unicode bleiben erhalten; Formelwerte werden neutralisiert.

Harness: [`qa/business-data/additional-goals.mjs`](../../../qa/business-data/additional-goals.mjs)
