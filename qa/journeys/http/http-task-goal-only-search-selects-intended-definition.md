# http-task-goal-only-search-selects-intended-definition

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A goal-only search finds the intended definition without including another task with a similar name.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A goal-only search finds the intended definition without including another task with a similar name.

Harness: [`qa/exploratory/engine-http-task-run-controls/journey.mjs`](../../../qa/exploratory/engine-http-task-run-controls/journey.mjs)
