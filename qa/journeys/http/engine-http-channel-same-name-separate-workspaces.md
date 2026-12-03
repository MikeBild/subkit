# engine-http-channel-same-name-separate-workspaces

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Two workspaces can register the same channel identifier and retrieve both distinct destination records.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Two workspaces can register the same channel identifier and retrieve both distinct destination records.

Harness: [`qa/exploratory/engine-http-channel-policy/journey.mjs`](../../../qa/exploratory/engine-http-channel-policy/journey.mjs)
