# http-task-turn-budget-maximum-validates-before-creation

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** An execution turn budget above 100 does not create a task, but the maximum valid turn budget is retained.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An execution turn budget above 100 does not create a task, but the maximum valid turn budget is retained.

Harness: [`qa/exploratory/engine-http-task-run-controls/journey.mjs`](../../../qa/exploratory/engine-http-task-run-controls/journey.mjs)
