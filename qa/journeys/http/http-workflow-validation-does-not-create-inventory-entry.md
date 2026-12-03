# http-workflow-validation-does-not-create-inventory-entry

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Validating a new workflow succeeds without adding it to the independent inventory.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise a workflow maintenance operation and read it back through an independent workspace identity.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Validating a new workflow succeeds without adding it to the independent inventory.

Harness: [`qa/exploratory/http-workflow-maintenance/journey.mjs`](../../../qa/exploratory/http-workflow-maintenance/journey.mjs)
