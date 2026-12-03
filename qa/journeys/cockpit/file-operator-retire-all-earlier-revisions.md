# file-operator-retire-all-earlier-revisions

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Auch frühere Revisionen einer zurückgezogenen Datei entfernen  
**Who:** File steward  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Versionierte Datei im Cockpit löschen und alte Versionsadresse sowie Nachbardatei unabhängig prüfen.  
**Read back through:** Cockpit, CLI und HTTP  
**Status:** automated · suite `file-data-management`

**Then (acceptance criteria):**

1. Nach Löschbestätigung sind frühere Revisionen und die Versionsliste der gewählten Datei nicht mehr abrufbar. Ein anderer Datensatz bleibt lesbar.

Harness: [`qa/exploratory/file-data-management/journey.mjs`](../../../qa/exploratory/file-data-management/journey.mjs)
