# execution-history-search-reopens-run-after-workflow-display-rename

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Find a historical run under its workflow’s renamed display name without changing its execution ID.  
**Who:** Workflow operator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Rename the workflow display name and search for earlier runs.  
**Read back through:** HTTP + CLI  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. After renaming a workflow without changing its slug, its earlier runs can be found by the new display name with the same IDs.

Harness: [`qa/exploratory/execution-origin/journey.mjs`](../../../qa/exploratory/execution-origin/journey.mjs)
