# engine-http-knowledge-unknown-path-returns-empty-selection

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A path filter for a nonexistent bundle document returns no chunks and an existing path still matches.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A path filter for a nonexistent bundle document returns no chunks and an existing path still matches.

Harness: [`qa/exploratory/engine-http-knowledge-document-contract/journey.mjs`](../../../qa/exploratory/engine-http-knowledge-document-contract/journey.mjs)
