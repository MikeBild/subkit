# http-task-deadline-minimum-validates-before-creation

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A runtime deadline below five minutes creates no task, while five minutes is accepted and retained.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A runtime deadline below five minutes creates no task, while five minutes is accepted and retained.

Harness: [`qa/exploratory/engine-http-task-run-controls/journey.mjs`](../../../qa/exploratory/engine-http-task-run-controls/journey.mjs)
