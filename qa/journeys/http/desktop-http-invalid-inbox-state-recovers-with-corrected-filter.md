# desktop-http-invalid-inbox-state-recovers-with-corrected-filter

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** An unsupported state filter is refused instead of returning an unfiltered inbox. A corrected filter returns the original quick note.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Collect synthetic items and verify the filter via an independent workspace identity.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An unsupported state filter is refused instead of returning an unfiltered inbox. A corrected filter returns the original quick note.

Harness: [`qa/exploratory/clipper-desktop-http-inbox-filters/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-inbox-filters/journey.mjs)
