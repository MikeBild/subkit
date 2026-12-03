# http-file-version-download-keeps-original-bytes

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Downloading a historical revision returns its original text without rolling back the current download.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Downloading a historical revision returns its original text without rolling back the current download.

Harness: [`qa/exploratory/engine-http-file-download-lifecycle/journey.mjs`](../../../qa/exploratory/engine-http-file-download-lifecycle/journey.mjs)
