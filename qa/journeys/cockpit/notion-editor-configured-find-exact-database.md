# notion-editor-configured-find-exact-database

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Richtige Notion-Datenbank unter ähnlichen Treffern finden  
**Who:** Notion-Redakteur  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Konfigurierte Suche ausführen und Datenbank anhand Typ, Titel und unabhängigen IDs bestimmen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `notion-editor`

**Then (acceptance criteria):**

1. Die ausgewählte Datenbank entspricht dem exakten Titel und Entitätstyp in der unabhängigen Suche.

Harness: [`qa/notion/journey.mjs`](../../../qa/notion/journey.mjs)
