# http-workflow-name-filter-ignores-description-matches

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The name-only filter includes a workflow named Azure Sparrow and excludes one that mentions it only in its description.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise a workflow maintenance operation and read it back through an independent workspace identity.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The name-only filter includes a workflow named Azure Sparrow and excludes one that mentions it only in its description.

Harness: [`qa/exploratory/http-workflow-maintenance/journey.mjs`](../../../qa/exploratory/http-workflow-maintenance/journey.mjs)
