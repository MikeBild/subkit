# http-task-page-limit-boundary-retains-catalog

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A page size greater than 200 is rejected and a corrected request returns the existing entry.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A page size greater than 200 is rejected and a corrected request returns the existing entry.

Harness: [`qa/exploratory/engine-http-task-run-controls/journey.mjs`](../../../qa/exploratory/engine-http-task-run-controls/journey.mjs)
