# http-execution-retains-version-id-after-workflow-edit

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** After editing a workflow, the previous execution still identifies its original version while the next run identifies the new one.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise a execution readback operation and read it back through an independent workspace identity.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. After editing a workflow, the previous execution still identifies its original version while the next run identifies the new one.

Harness: [`qa/exploratory/http-execution-readback/journey.mjs`](../../../qa/exploratory/http-execution-readback/journey.mjs)
