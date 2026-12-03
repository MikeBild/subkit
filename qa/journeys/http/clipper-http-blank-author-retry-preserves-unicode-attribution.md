# clipper-http-blank-author-retry-preserves-unicode-attribution

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** An explicitly blank author is rejected. Retrying with a Unicode author saves the original attribution with outer spaces removed.  
**Who:** Inbox curator  
**Given:** Synthetic clips and notes with separate writer and reader identities.  
**When:** Create synthetic captures or notes through Engine HTTP and verify inbox state through a separate identity.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An explicitly blank author is rejected. Retrying with a Unicode author saves the original attribution with outer spaces removed.

Harness: [`qa/exploratory/clipper-author-and-desktop-state-validation/journey.mjs`](../../../qa/exploratory/clipper-author-and-desktop-state-validation/journey.mjs)
