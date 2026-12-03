# http-task-timezone-only-edit-recalculates-schedule

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Changing only the timezone of a recurring task is reported as a schedule change and persists the same cron expression.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Changing only the timezone of a recurring task is reported as a schedule change and persists the same cron expression.

Harness: [`qa/exploratory/engine-http-task-run-controls/journey.mjs`](../../../qa/exploratory/engine-http-task-run-controls/journey.mjs)
