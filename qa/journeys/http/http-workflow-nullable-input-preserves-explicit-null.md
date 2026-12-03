# http-workflow-nullable-input-preserves-explicit-null

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A declared nullable property accepts an explicit null and stores it without treating the property as absent.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise a workflow schemas operation and read it back through an independent workspace identity.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A declared nullable property accepts an explicit null and stores it without treating the property as absent.

Harness: [`qa/exploratory/http-workflow-schema/journey.mjs`](../../../qa/exploratory/http-workflow-schema/journey.mjs)
