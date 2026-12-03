# http-workflow-invalid-name-rejects-metadata-update

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** An empty workflow name returns a validation error and leaves the previous name and the category intact.  
**Who:** Workflow operator  
**Given:** Synthetic workflows with separate writer and reader identities.  
**When:** Update workflow metadata and verify the resulting detail and filtered catalog through a separate identity.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An empty workflow name returns a validation error and leaves the previous name and the category intact.

Harness: [`qa/exploratory/http-workflow-metadata-controls/journey.mjs`](../../../qa/exploratory/http-workflow-metadata-controls/journey.mjs)
