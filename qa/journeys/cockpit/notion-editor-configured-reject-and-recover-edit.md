# notion-editor-configured-reject-and-recover-edit

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Fehlerhafte Notion-Änderung korrigieren  
**Who:** Notion-Redakteur  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Ungültigen Stage-Wert senden und nach Rücklesung eine gültige Änderung freigeben.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `notion-editor`

**Then (acceptance criteria):**

1. Ungültige Änderung lässt Daten unverändert. Korrektur setzt Stage und behält benachbarte Felder.

Harness: [`qa/notion/journey.mjs`](../../../qa/notion/journey.mjs)
