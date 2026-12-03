# http-file-finalize-repeat-preserves-content

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A second finalize reports a conflict after publication and neither changes the content version nor makes the file unreadable.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise a upload lifecycle operation and read it back through an independent workspace identity.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. apps/engine/src/http/routes/files.ts:263-273,294-300; apps/engine/src/files/service/intake.ts:304-309. A second finalize reports a conflict after publication and neither changes the content version nor makes the file unreadable.

Harness: [`qa/exploratory/engine-http-upload-lifecycle/journey.mjs`](../../../qa/exploratory/engine-http-upload-lifecycle/journey.mjs)
