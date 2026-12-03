# desktop-http-category-does-not-group-addressless-note

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** An addressless quick note stays ungrouped in the same category as a browser capture with a website group.  
**Who:** Inbox curator  
**Given:** Synthetic clips and notes with separate writer and reader identities.  
**When:** Create synthetic captures or notes through Engine HTTP and verify inbox state through a separate identity.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An addressless quick note stays ungrouped in the same category as a browser capture with a website group.

Harness: [`qa/exploratory/clipper-recapture-and-desktop-note-group/journey.mjs`](../../../qa/exploratory/clipper-recapture-and-desktop-note-group/journey.mjs)
