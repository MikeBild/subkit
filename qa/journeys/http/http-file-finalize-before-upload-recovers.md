# http-file-finalize-before-upload-recovers

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Finalizing an empty slot reports the missing object without consuming the slot, so normal upload and finalization can recover it.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise a upload lifecycle operation and read it back through an independent workspace identity.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. apps/engine/src/http/routes/files.ts:251-273,295-311. Finalizing an empty slot reports the missing object without consuming the slot, so normal upload and finalization can recover it.

Harness: [`qa/exploratory/engine-http-upload-lifecycle/journey.mjs`](../../../qa/exploratory/engine-http-upload-lifecycle/journey.mjs)
