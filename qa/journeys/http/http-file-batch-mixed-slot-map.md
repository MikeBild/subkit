# http-file-batch-mixed-slot-map

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A mixed batch maps each input position to its existing file or a separate upload grant for new bytes.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise a upload lifecycle operation and read it back through an independent workspace identity.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. apps/engine/src/api/files-schemas.ts:130-147; apps/engine/src/http/routes/files.ts:228-248. A mixed batch maps each input position to its existing file or a separate upload grant for new bytes.

Harness: [`qa/exploratory/engine-http-upload-lifecycle/journey.mjs`](../../../qa/exploratory/engine-http-upload-lifecycle/journey.mjs)
