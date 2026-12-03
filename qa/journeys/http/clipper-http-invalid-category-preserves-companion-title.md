# clipper-http-invalid-category-preserves-companion-title

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A clip edit with an invalid category is rejected before changing the title, and a corrected edit applies both fields.  
**Who:** Inbox curator  
**Given:** Synthetic clips and notes with separate writer and reader identities.  
**When:** Create synthetic captures or notes through Engine HTTP and verify inbox state through a separate identity.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A clip edit with an invalid category is rejected before changing the title, and a corrected edit applies both fields.

Harness: [`qa/exploratory/clipper-atomic-edit-and-desktop-note-state/journey.mjs`](../../../qa/exploratory/clipper-atomic-edit-and-desktop-note-state/journey.mjs)
