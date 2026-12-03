# engine-http-knowledge-restore-current-returns-conflict

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Restoring an already-current knowledge version is rejected and does not append a duplicate history row.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Restoring an already-current knowledge version is rejected and does not append a duplicate history row.

Harness: [`qa/exploratory/engine-http-knowledge-version-restore/journey.mjs`](../../../qa/exploratory/engine-http-knowledge-version-restore/journey.mjs)
