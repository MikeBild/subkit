# clipper-http-retry-absorbed-capture-keeps-one-evidence-entry

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Retrying a second capture absorbed by an open clip does not append the same evidence twice.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Retrying a second capture absorbed by an open clip does not append the same evidence twice.

Harness: [`qa/exploratory/clipper-desktop-http-readback/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-readback/journey.mjs)
