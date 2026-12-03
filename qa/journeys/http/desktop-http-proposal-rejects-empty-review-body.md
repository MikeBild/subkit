# desktop-http-proposal-rejects-empty-review-body

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** An empty review body cannot create a proposal for a selected note, but a corrected body can.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An empty review body cannot create a proposal for a selected note, but a corrected body can.

Harness: [`qa/exploratory/clipper-desktop-http-review-boundaries/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-review-boundaries/journey.mjs)
