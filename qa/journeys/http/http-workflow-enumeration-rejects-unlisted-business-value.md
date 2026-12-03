# http-workflow-enumeration-rejects-unlisted-business-value

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A value outside an input enumeration is refused before a run is stored, while a listed value runs.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise a workflow schemas operation and read it back through an independent workspace identity.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A value outside an input enumeration is refused before a run is stored, while a listed value runs.

Harness: [`qa/exploratory/http-workflow-schema/journey.mjs`](../../../qa/exploratory/http-workflow-schema/journey.mjs)
