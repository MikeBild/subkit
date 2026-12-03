# http-workflow-history-metadata-edit-preserves-checksums

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Renaming a workflow saves its new title without creating or rewriting any stored definition version.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise a workflow maintenance operation and read it back through an independent workspace identity.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Renaming a workflow saves its new title without creating or rewriting any stored definition version.

Harness: [`qa/exploratory/http-workflow-maintenance/journey.mjs`](../../../qa/exploratory/http-workflow-maintenance/journey.mjs)
