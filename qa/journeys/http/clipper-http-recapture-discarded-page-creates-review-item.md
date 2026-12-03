# clipper-http-recapture-discarded-page-creates-review-item

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Collecting a page again after discarding it creates a reviewable item while the original stays discarded.  
**Who:** Inbox curator  
**Given:** Synthetic clips and notes with separate writer and reader identities.  
**When:** Create synthetic captures or notes through Engine HTTP and verify inbox state through a separate identity.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Collecting a page again after discarding it creates a reviewable item while the original stays discarded.

Harness: [`qa/exploratory/clipper-recapture-and-desktop-note-group/journey.mjs`](../../../qa/exploratory/clipper-recapture-and-desktop-note-group/journey.mjs)
