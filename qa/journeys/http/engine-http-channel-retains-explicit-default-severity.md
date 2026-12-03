# engine-http-channel-retains-explicit-default-severity

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A new channel retains its explicit default severity instead of replacing it with the omitted-value default.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A new channel retains its explicit default severity instead of replacing it with the omitted-value default.

Harness: [`qa/exploratory/engine-http-channel-policy/journey.mjs`](../../../qa/exploratory/engine-http-channel-policy/journey.mjs)
