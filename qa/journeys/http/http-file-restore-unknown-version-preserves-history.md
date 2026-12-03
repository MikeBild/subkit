# http-file-restore-unknown-version-preserves-history

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Restoring a nonexistent revision returns not_found without mutating the existing version history.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Restoring a nonexistent revision returns not_found without mutating the existing version history.

Harness: [`qa/exploratory/engine-http-file-download-lifecycle/journey.mjs`](../../../qa/exploratory/engine-http-file-download-lifecycle/journey.mjs)
