# desktop-http-return-note-from-review-to-collected

Desktop journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Return a quick note to collected while keeping its identity  
**Who:** Intake operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Return a note from reviewing to collected, retaining its identity and original snapshot while removing it from the review queue.  
**Read back through:** HTTP (Desktop quick note intake)  
**Status:** automated · suite `launcher-clipper-desktop-http-edit-contract`

**Then (acceptance criteria):**

1. Returning a reviewing note to collected keeps its ID and original snapshot and removes it from the reviewing list.

Harness: [`qa/exploratory/clipper-desktop-http-edit-contract/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-edit-contract/journey.mjs)
