# http-file-restore-current-version-is-noop

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Attempting to restore the currently served version gives an explicit conflict without adding a revision.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Attempting to restore the currently served version gives an explicit conflict without adding a revision.

Harness: [`qa/exploratory/engine-http-file-download-lifecycle/journey.mjs`](../../../qa/exploratory/engine-http-file-download-lifecycle/journey.mjs)
