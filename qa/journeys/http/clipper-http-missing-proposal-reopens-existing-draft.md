# clipper-http-missing-proposal-reopens-existing-draft

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** An unknown proposal returns not_found and the known draft can still be reopened unchanged.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An unknown proposal returns not_found and the known draft can still be reopened unchanged.

Harness: [`qa/exploratory/clipper-desktop-http-review-boundaries/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-review-boundaries/journey.mjs)
