# airtable-inventory-update-quantity-preserve-fields

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Bestandsmenge ändern und übrige Artikelwerte erhalten  
**Who:** Inventarverwalter  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Konfiguriertes PATCH auf KEEP-17 ausführen und den gespeicherten Artikel unabhängig abrufen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `airtable-inventory`

**Then (acceptance criteria):**

1. Menge wird auf 11 gesetzt. SKU und Status bleiben gleich.

Harness: [`qa/airtable/journey.mjs`](../../../qa/airtable/journey.mjs)
