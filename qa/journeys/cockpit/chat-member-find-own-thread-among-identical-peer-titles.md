# chat-member-find-own-thread-among-identical-peer-titles

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Eigenen Chat unter gleichnamigen Gesprächen wiederfinden  
**Who:** Two workspace members  
**Given:** Managed Cloud, signed Engine and fresh Cockpit sessions, bundled model mock, independent personal HTTP queries.  
**When:** Search the exact shared title from both member principals and reopen each result independently.  
**Read back through:** Signed Cockpit Chromium and HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Each member’s fresh personal search returns exactly their own matching thread when a peer has the identical title.
