# workflow-optional-object-distinguishes-omission-from-null

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Allow omitted optional-object input but reject explicit null for an object contract.  
**Who:** Workflow operator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Compare explicit null with omission for an optional object schema.  
**Read back through:** HTTP + CLI  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Explicit null violates an object contract, but an omitted optional object is read back as an empty object.

Harness: [`qa/exploratory/workflow-input-behavior/journey.mjs`](../../../qa/exploratory/workflow-input-behavior/journey.mjs)
