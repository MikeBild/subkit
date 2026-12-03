# airtable-inventory-delete-only-obsolete-record

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Nur den ausgemusterten Airtable-Artikel löschen  
**Who:** Inventarverwalter  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Explizit gebundenes DELETE für OLD-17 freigeben und beide Artikel unabhängig abrufen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `airtable-inventory`

**Then (acceptance criteria):**

1. OLD-17 verschwindet. KEEP-17 bleibt vollständig erhalten.

Harness: [`qa/airtable/journey.mjs`](../../../qa/airtable/journey.mjs)
