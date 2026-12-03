# airtable-inventory-select-destination-and-create

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Bestandsartikel in der richtigen Airtable-Tabelle anlegen  
**Who:** Inventarverwalter  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Exakte Basis und Tabelle ermitteln, konfigurierten Create freigeben und Datensatz separat öffnen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `airtable-inventory`

**Then (acceptance criteria):**

1. Genau ein Artikel mit den vorgegebenen Daten entsteht in der Zieltabelle. Die Nachbartabelle bleibt unverändert.

Harness: [`qa/airtable/journey.mjs`](../../../qa/airtable/journey.mjs)
