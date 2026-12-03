# workflow-nested-extra-field-does-not-create-a-run

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Enforce closed nested object shape and reject an extra field before a run is recorded.  
**Who:** Workflow operator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Send an extra nested field to a closed object contract and then remove it.  
**Read back through:** HTTP + CLI  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An undeclared nested field violates the closed object contract without creating a run. A corrected object works.

Harness: [`qa/exploratory/workflow-input-behavior/journey.mjs`](../../../qa/exploratory/workflow-input-behavior/journey.mjs)
