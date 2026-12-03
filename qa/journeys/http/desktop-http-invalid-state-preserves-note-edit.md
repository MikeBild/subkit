# desktop-http-invalid-state-preserves-note-edit

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** An unsupported state rejects the whole note edit. Correcting the state saves the new body and moves the note to review.  
**Who:** Inbox curator  
**Given:** Synthetic clips and notes with separate writer and reader identities.  
**When:** Create synthetic captures or notes through Engine HTTP and verify inbox state through a separate identity.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An unsupported state rejects the whole note edit. Correcting the state saves the new body and moves the note to review.

Harness: [`qa/exploratory/clipper-author-and-desktop-state-validation/journey.mjs`](../../../qa/exploratory/clipper-author-and-desktop-state-validation/journey.mjs)
