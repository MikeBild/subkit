# http-setup-connector-suggestions-boundary

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A 50-slug service selection round-trips  
**Who:** Workspace member  
**Given:** Synthetic preferences and independently issued read credential for the same personal record.  
**When:** Save at the published maximum and attempt an oversized replacement.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A 50-slug service selection round-trips; a 51-slug replacement is rejected and preserves the previous selection.

Harness: [`qa/exploratory/http-setup-boundaries/journey.mjs`](../../../qa/exploratory/http-setup-boundaries/journey.mjs)
