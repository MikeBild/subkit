# desktop-http-pdf-working-title-does-not-rename-attachment

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A custom inbox title for a PDF leaves the original attachment name intact and the original filename appears in the summary.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A custom inbox title for a PDF leaves the original attachment name intact and the original filename appears in the summary.

Harness: [`qa/exploratory/clipper-desktop-http-review-boundaries/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-review-boundaries/journey.mjs)
