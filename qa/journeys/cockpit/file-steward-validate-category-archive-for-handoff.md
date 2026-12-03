# file-steward-validate-category-archive-for-handoff

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Freigegebene Dateien als eigenständig lesbares Paket weitergeben  
**Who:** File steward  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Freigabekategorie als Datei-Paket exportieren und ZIP sowie Nutzdaten unabhängig lesen.  
**Read back through:** Cockpit, CLI und HTTP  
**Status:** automated · suite `file-data-management`

**Then (acceptance criteria):**

1. Der kategoriebeschränkte Datei-Export enthält die ausgewählten Dateien mit unveränderten Bytes und lässt sich unabhängig prüfen.

Harness: [`qa/exploratory/file-data-management/journey.mjs`](../../../qa/exploratory/file-data-management/journey.mjs)
