# file-operator-page-through-exact-owner-attachments

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Alle Anhänge des gewählten Objekts seitenweise erfassen  
**Who:** File steward  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Dateien mit zwei Connectors verknüpfen, Seiten der ausgewählten Verknüpfung lesen und IDs vergleichen.  
**Read back through:** Cockpit, CLI und HTTP  
**Status:** automated · suite `file-data-management`

**Then (acceptance criteria):**

1. Die nach Eigentümer gefilterte CLI-Liste liefert jeden verknüpften Dateieintrag genau einmal über ihre Pagination.

Harness: [`qa/exploratory/file-data-management/journey.mjs`](../../../qa/exploratory/file-data-management/journey.mjs)
