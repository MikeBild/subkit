# clipper-http-capture-filter-includes-restored-drafts

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The capture origin filter includes recovered and fresh source captures, and excludes notes without a source address.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Collect synthetic items and verify the filter via an independent workspace identity.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The capture origin filter includes recovered and fresh source captures, and excludes notes without a source address.

Harness: [`qa/exploratory/clipper-desktop-http-inbox-filters/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-inbox-filters/journey.mjs)
