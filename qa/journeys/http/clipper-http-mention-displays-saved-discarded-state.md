# clipper-http-mention-displays-saved-discarded-state

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** An exact mention lookup reflects the current discarded state after a user moves a source out of the active inbox.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An exact mention lookup reflects the current discarded state after a user moves a source out of the active inbox.

Harness: [`qa/exploratory/clipper-desktop-http-review-boundaries/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-review-boundaries/journey.mjs)
