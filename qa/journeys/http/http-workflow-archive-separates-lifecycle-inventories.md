# http-workflow-archive-separates-lifecycle-inventories

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A newly archived workflow leaves the active inventory and remains visible when archived is selected.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise a workflow maintenance operation and read it back through an independent workspace identity.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A newly archived workflow leaves the active inventory and remains visible when archived is selected.

Harness: [`qa/exploratory/http-workflow-maintenance/journey.mjs`](../../../qa/exploratory/http-workflow-maintenance/journey.mjs)
