# http-file-open-ended-range-reads-tail

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** An open-ended byte request returns the rest of the file with its exact end and byte count.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An open-ended byte request returns the rest of the file with its exact end and byte count.

Harness: [`qa/exploratory/engine-http-file-download-lifecycle/journey.mjs`](../../../qa/exploratory/engine-http-file-download-lifecycle/journey.mjs)
