# http-workflow-array-cardinality-rejects-underfilled-batch

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** An underfilled array is refused before a run is stored, and the minimum accepted allocation is executable.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise a workflow schemas operation and read it back through an independent workspace identity.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An underfilled array is refused before a run is stored, and the minimum accepted allocation is executable.

Harness: [`qa/exploratory/http-workflow-schema/journey.mjs`](../../../qa/exploratory/http-workflow-schema/journey.mjs)
