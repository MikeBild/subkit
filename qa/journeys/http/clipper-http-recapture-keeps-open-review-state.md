# clipper-http-recapture-keeps-open-review-state

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Recapturing a page during an open review adds source evidence without restarting or discarding the review.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Recapturing a page during an open review adds source evidence without restarting or discarding the review.

Harness: [`qa/exploratory/clipper-desktop-http-provenance-b/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-provenance-b/journey.mjs)
