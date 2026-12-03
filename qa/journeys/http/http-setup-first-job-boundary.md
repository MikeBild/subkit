# http-setup-first-job-boundary

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A 120-character first-job suggestion round-trips exactly  
**Who:** Workspace member  
**Given:** Synthetic preferences and independently issued read credential for the same personal record.  
**When:** Save at the published maximum and attempt an oversized replacement.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A 120-character first-job suggestion round-trips exactly; a 121-character replacement is rejected and preserves it.

Harness: [`qa/exploratory/http-setup-boundaries/journey.mjs`](../../../qa/exploratory/http-setup-boundaries/journey.mjs)
