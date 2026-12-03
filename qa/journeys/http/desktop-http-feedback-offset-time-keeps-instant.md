# desktop-http-feedback-offset-time-keeps-instant

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A recent offline timestamp with a non-hour offset is preserved as the same absolute instant.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A recent offline timestamp with a non-hour offset is preserved as the same absolute instant.

Harness: [`qa/exploratory/desktop-http-feedback-readback/journey.mjs`](../../../qa/exploratory/desktop-http-feedback-readback/journey.mjs)
