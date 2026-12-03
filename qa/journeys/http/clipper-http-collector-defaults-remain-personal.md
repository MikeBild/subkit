# clipper-http-collector-defaults-remain-personal

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Collectors in one workspace can save different personal category defaults, and category-free captures follow each collector’s choice.  
**Who:** Inbox curator  
**Given:** Synthetic clips and notes with separate writer and reader identities.  
**When:** Create synthetic captures or notes through Engine HTTP and verify inbox state through a separate identity.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Collectors in one workspace can save different personal category defaults, and category-free captures follow each collector’s choice.

Harness: [`qa/exploratory/clipper-personal-defaults-and-desktop-mention-id/journey.mjs`](../../../qa/exploratory/clipper-personal-defaults-and-desktop-mention-id/journey.mjs)
