# clipper-http-changing-category-keeps-existing-source-evidence

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reclassifying a clip preserves previously attached evidence as well as its original source.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Reclassifying a clip preserves previously attached evidence as well as its original source.

Harness: [`qa/exploratory/clipper-desktop-http-inbox-lifecycle/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-inbox-lifecycle/journey.mjs)
