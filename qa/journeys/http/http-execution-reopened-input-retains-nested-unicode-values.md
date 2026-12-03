# http-execution-reopened-input-retains-nested-unicode-values

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reopening a saved execution retains the exact nested Unicode request input, including empty and false values.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise a execution readback operation and read it back through an independent workspace identity.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Reopening a saved execution retains the exact nested Unicode request input, including empty and false values.

Harness: [`qa/exploratory/http-execution-readback/journey.mjs`](../../../qa/exploratory/http-execution-readback/journey.mjs)
