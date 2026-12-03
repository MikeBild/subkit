# notion-editor-configured-create-and-reopen-page

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Notion-Seite einmal anlegen und wieder öffnen  
**Who:** Notion-Redakteur  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Freigegebenen konfigurierten Create-Aufruf ausführen und die Seite unabhängig nach ID öffnen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `notion-editor`

**Then (acceptance criteria):**

1. Genau eine Seite wird gespeichert und anschließend mit gleicher ID und gleichem Titel gelesen.

Harness: [`qa/notion/journey.mjs`](../../../qa/notion/journey.mjs)
