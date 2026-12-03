# desktop-http-empty-note-retry-creates-one-item

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** An empty Desktop quick note is rejected without leaving an inbox item and the corrected retry collects exactly one note.  
**Who:** Inbox curator  
**Given:** Synthetic clips and notes with separate writer and reader identities.  
**When:** Create synthetic captures or notes through Engine HTTP and verify inbox state through a separate identity.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An empty Desktop quick note is rejected without leaving an inbox item and the corrected retry collects exactly one note.

Harness: [`qa/exploratory/clipper-parallel-edit-and-desktop-empty-note/journey.mjs`](../../../qa/exploratory/clipper-parallel-edit-and-desktop-empty-note/journey.mjs)
