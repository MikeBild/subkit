# execution-history-reconstruct-workflow-failures-while-new-run-completes

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Follow returned cursors to recover every original failed run once, newest first, across a new matching completion.  
**Who:** Support analyst  
**Given:** Signed v12.1.6 Engine and CLI on isolated managed Linux; real approved synthetic workflow executions, no database row seeding.  
**When:** Follow returned cursors to recover every original failed run once, newest first, across a new matching completion.  
**Read back through:** HTTP, signed CLI and Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Follow returned cursors to recover every original failed run once, newest first, across a new matching completion.

Harness: [`qa/exploratory/execution-pagination/journey.mjs`](../../../qa/exploratory/execution-pagination/journey.mjs)
