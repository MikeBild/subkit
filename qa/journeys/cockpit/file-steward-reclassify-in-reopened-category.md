# file-steward-reclassify-in-reopened-category

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Eine Datei im richtigen Arbeitsbestand ablegen  
**Who:** File steward  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Kategorie einer ausgewählten Datei ändern und die betroffene Cockpit-Ansicht erneut öffnen.  
**Read back through:** Cockpit, CLI und HTTP  
**Status:** automated · suite `file-data-management`

**Then (acceptance criteria):**

1. Eine gezielt umkategorisierte Datei erscheint nur in der neuen Kategorie. Ihre Identität und ihre Bytes bleiben erhalten.

Harness: [`qa/exploratory/file-data-management/journey.mjs`](../../../qa/exploratory/file-data-management/journey.mjs)
