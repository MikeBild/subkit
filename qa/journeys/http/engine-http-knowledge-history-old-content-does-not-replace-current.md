# engine-http-knowledge-history-old-content-does-not-replace-current

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reading an older knowledge document returns its original text without altering the current document.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Reading an older knowledge document returns its original text without altering the current document.

Harness: [`qa/exploratory/engine-http-knowledge-version-restore/journey.mjs`](../../../qa/exploratory/engine-http-knowledge-version-restore/journey.mjs)
