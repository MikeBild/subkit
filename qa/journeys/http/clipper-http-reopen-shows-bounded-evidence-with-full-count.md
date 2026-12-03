# clipper-http-reopen-shows-bounded-evidence-with-full-count

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reopening a heavily recaptured page returns at most 20 evidence entries but counts all 21.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Reopening a heavily recaptured page returns at most 20 evidence entries but counts all 21.

Harness: [`qa/exploratory/clipper-desktop-http-readback/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-readback/journey.mjs)
