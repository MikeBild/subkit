# engine-http-knowledge-restore-missing-version-keeps-current

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A missing knowledge version cannot replace the current document or alter its retained history.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A missing knowledge version cannot replace the current document or alter its retained history.

Harness: [`qa/exploratory/engine-http-knowledge-version-restore/journey.mjs`](../../../qa/exploratory/engine-http-knowledge-version-restore/journey.mjs)
