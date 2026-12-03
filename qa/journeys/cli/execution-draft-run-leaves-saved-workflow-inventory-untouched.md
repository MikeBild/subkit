# execution-draft-run-leaves-saved-workflow-inventory-untouched

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Run an inline draft from the CLI without committing it to the saved workflow catalog.  
**Who:** Workflow operator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Run an unsaved definition from the signed CLI.  
**Read back through:** HTTP + CLI  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A CLI draft completes and can be reopened as an execution, without adding its definition to the saved inventory.

Harness: [`qa/exploratory/execution-origin/journey.mjs`](../../../qa/exploratory/execution-origin/journey.mjs)
