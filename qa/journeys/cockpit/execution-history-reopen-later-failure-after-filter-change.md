# execution-history-reopen-later-failure-after-filter-change

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Return to a workflow failure filter and reopen the same older failed step from a later Cockpit page.  
**Who:** Support analyst  
**Given:** Signed v12.1.6 Engine and CLI on isolated managed Linux; real approved synthetic workflow executions, no database row seeding.  
**When:** Return to a workflow failure filter and reopen the same older failed step from a later Cockpit page.  
**Read back through:** HTTP, signed CLI and Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Return to a workflow failure filter and reopen the same older failed step from a later Cockpit page.

Harness: [`qa/exploratory/execution-pagination/journey.mjs`](../../../qa/exploratory/execution-pagination/journey.mjs)
