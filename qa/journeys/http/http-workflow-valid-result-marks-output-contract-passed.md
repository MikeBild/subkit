# http-workflow-valid-result-marks-output-contract-passed

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A result matching a declared output schema is returned and the persisted outcome marks the contract passed.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise a workflow schemas operation and read it back through an independent workspace identity.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A result matching a declared output schema is returned and the persisted outcome marks the contract passed.

Harness: [`qa/exploratory/http-workflow-schema/journey.mjs`](../../../qa/exploratory/http-workflow-schema/journey.mjs)
