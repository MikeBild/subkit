# notion-editor-configured-filter-ready-business-rows

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Redaktionell freigegebene Notion-Zeilen selektieren  
**Who:** Notion-Redakteur  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Explizit konfigurierten Stage=Ready-Filter mit einer ungefilterten Kopie vergleichen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `notion-editor`

**Then (acceptance criteria):**

1. Der gefilterte Verbraucher liefert nur die passende Zeile und ihre gespeicherte Referenz.

Harness: [`qa/notion/journey.mjs`](../../../qa/notion/journey.mjs)
