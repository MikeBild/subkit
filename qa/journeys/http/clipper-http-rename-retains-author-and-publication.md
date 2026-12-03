# clipper-http-rename-retains-author-and-publication

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Renaming a collected page leaves its author, publication text and captured title available as original provenance.  
**Who:** Inbox curator  
**Given:** Synthetic clips and notes with separate writer and reader identities.  
**When:** Create synthetic captures or notes through Engine HTTP and verify inbox state through a separate identity.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Renaming a collected page leaves its author, publication text and captured title available as original provenance.

Harness: [`qa/exploratory/clipper-provenance-and-desktop-timestamp/journey.mjs`](../../../qa/exploratory/clipper-provenance-and-desktop-timestamp/journey.mjs)
