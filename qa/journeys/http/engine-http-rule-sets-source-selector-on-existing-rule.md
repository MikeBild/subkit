# engine-http-rule-sets-source-selector-on-existing-rule

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** An existing unrestricted rule can be limited to two sources without replacing its routing or changing an unrestricted sibling.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An existing unrestricted rule can be limited to two sources without replacing its routing or changing an unrestricted sibling.

Harness: [`qa/exploratory/engine-http-channel-policy/journey.mjs`](../../../qa/exploratory/engine-http-channel-policy/journey.mjs)
