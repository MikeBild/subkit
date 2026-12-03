# desktop-http-body-edit-keeps-existing-annotation

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A body-only edit retains the separate annotation and original body of a quick note.  
**Who:** Inbox curator  
**Given:** Synthetic clips and notes with separate writer and reader identities.  
**When:** Create synthetic captures or notes through Engine HTTP and verify inbox state through a separate identity.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A body-only edit retains the separate annotation and original body of a quick note.

Harness: [`qa/exploratory/clipper-review-move-and-desktop-annotation/journey.mjs`](../../../qa/exploratory/clipper-review-move-and-desktop-annotation/journey.mjs)
