# chat-composer-recovers-pending-file-after-engine-restart

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Wartenden Chat-Anhang nach einem Engine-Neustart übernehmen  
**Who:** Workspace member  
**Given:** Signed v12.1.6 Engine in Managed Cloud, synthetic workspace and independent HTTP credential.  
**When:** Wartenden Chat-Anhang nach einem Engine-Neustart übernehmen  
**Read back through:** Documented HTTP API  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A still-valid staged attachment retains its pending ID, file ID and expiry after a real restart. The member can claim it and read the exact bytes.

Harness: [`qa/chat-package23/r4.mjs`](../../../qa/chat-package23/r4.mjs)
