# engine-http-knowledge-empty-document-does-not-erase-source

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** An empty replacement is rejected without erasing the document and a nonempty correction persists.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An empty replacement is rejected without erasing the document and a nonempty correction persists.

Harness: [`qa/exploratory/engine-http-knowledge-document-contract/journey.mjs`](../../../qa/exploratory/engine-http-knowledge-document-contract/journey.mjs)
