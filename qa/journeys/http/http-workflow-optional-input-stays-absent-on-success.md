# http-workflow-optional-input-stays-absent-on-success

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Submitting an empty object to a workflow with an optional field succeeds without inventing the missing field.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise a workflow schemas operation and read it back through an independent workspace identity.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Submitting an empty object to a workflow with an optional field succeeds without inventing the missing field.

Harness: [`qa/exploratory/http-workflow-schema/journey.mjs`](../../../qa/exploratory/http-workflow-schema/journey.mjs)
