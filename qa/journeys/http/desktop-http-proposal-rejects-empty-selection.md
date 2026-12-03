# desktop-http-proposal-rejects-empty-selection

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** An empty selection cannot create a review proposal, while adding the intended note makes a corrected request succeed.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An empty selection cannot create a review proposal, while adding the intended note makes a corrected request succeed.

Harness: [`qa/exploratory/clipper-desktop-http-proposal-review/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-proposal-review/journey.mjs)
