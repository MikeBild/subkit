# notion-editor-configured-read-children-in-provider-order

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Unmittelbare Notion-Blöcke über mehrere Seiten lesen  
**Who:** Notion-Redakteur  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Konfigurierten Blockabruf mit Cursor ausführen und Reihenfolge unabhängig vergleichen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `notion-editor`

**Then (acceptance criteria):**

1. Alle unmittelbar untergeordneten Blöcke erscheinen einmal in der Anbieterreihenfolge.

Harness: [`qa/notion/journey.mjs`](../../../qa/notion/journey.mjs)
