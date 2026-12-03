# http-file-out-of-bounds-range-recovers

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A byte request starting exactly at EOF is rejected and a corrected request still retrieves the last byte.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A byte request starting exactly at EOF is rejected and a corrected request still retrieves the last byte.

Harness: [`qa/exploratory/engine-http-file-download-lifecycle/journey.mjs`](../../../qa/exploratory/engine-http-file-download-lifecycle/journey.mjs)
