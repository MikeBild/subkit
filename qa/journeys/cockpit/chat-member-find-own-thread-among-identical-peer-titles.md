# chat-member-find-own-thread-among-identical-peer-titles

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Find your own chat among conversations with the identical title  
**Who:** Two workspace members  
**Given:** Managed Cloud, signed Engine and fresh Cockpit sessions, bundled model mock, independent personal HTTP queries.  
**When:** Search the exact shared title from both member principals and reopen each result independently.  
**Read back through:** Signed Cockpit Chromium and HTTP  
**Status:** automated · suite `launcher-qa14517-cockpit`

**Then (acceptance criteria):**

1. Each member’s fresh personal search returns exactly their own matching thread when a peer has the identical title.

Harness: [`qa/cockpit/qa14517/journey.mjs`](../../../qa/cockpit/qa14517/journey.mjs)
