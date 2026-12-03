# engine-http-channel-replaces-rate-ceiling

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A channel rate edit takes effect on the same destination while another channel retains its own distinct limit.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A channel rate edit takes effect on the same destination while another channel retains its own distinct limit.

Harness: [`qa/exploratory/engine-http-channel-policy/journey.mjs`](../../../qa/exploratory/engine-http-channel-policy/journey.mjs)
