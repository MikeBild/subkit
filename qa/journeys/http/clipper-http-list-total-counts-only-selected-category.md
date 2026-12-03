# clipper-http-list-total-counts-only-selected-category

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The inbox list’s reported total counts only the returned category entries, not all captures.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The inbox list’s reported total counts only the returned category entries, not all captures.

Harness: [`qa/exploratory/clipper-desktop-http-inbox-readback/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-inbox-readback/journey.mjs)
