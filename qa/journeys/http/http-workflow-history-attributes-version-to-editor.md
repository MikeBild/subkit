# http-workflow-history-attributes-version-to-editor

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Version history attributes the first definition and a later edit to their respective human editors.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise a workflow maintenance operation and read it back through an independent workspace identity.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Version history attributes the first definition and a later edit to their respective human editors.

Harness: [`qa/exploratory/http-workflow-maintenance/journey.mjs`](../../../qa/exploratory/http-workflow-maintenance/journey.mjs)
