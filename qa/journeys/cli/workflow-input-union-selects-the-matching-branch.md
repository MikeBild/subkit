# workflow-input-union-selects-the-matching-branch

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Enforce mutually exclusive input alternatives and keep the declared accepted branch intact.  
**Who:** Workflow operator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Supply mismatched fields for a oneOf branch and then a matching payload.  
**Read back through:** HTTP + CLI  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A workflow with exclusive object alternatives rejects fields from the wrong branch and accepts an intact matching object.

Harness: [`qa/exploratory/workflow-input-behavior/journey.mjs`](../../../qa/exploratory/workflow-input-behavior/journey.mjs)
