# clipper-http-parallel-edits-save-one-version

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Two concurrently submitted edits with the same expected version produce one accepted edit and one version conflict.  
**Who:** Inbox curator  
**Given:** Synthetic clips and notes with separate writer and reader identities.  
**When:** Create synthetic captures or notes through Engine HTTP and verify inbox state through a separate identity.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Two concurrently submitted edits with the same expected version produce one accepted edit and one version conflict.

Harness: [`qa/exploratory/clipper-parallel-edit-and-desktop-empty-note/journey.mjs`](../../../qa/exploratory/clipper-parallel-edit-and-desktop-empty-note/journey.mjs)
