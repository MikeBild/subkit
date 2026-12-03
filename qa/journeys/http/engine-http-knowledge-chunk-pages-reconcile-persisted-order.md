# engine-http-knowledge-chunk-pages-reconcile-persisted-order

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Successive single-chunk pages reconstruct the document order without omissions or repeats.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Successive single-chunk pages reconstruct the document order without omissions or repeats.

Harness: [`qa/exploratory/engine-http-knowledge-document-contract/journey.mjs`](../../../qa/exploratory/engine-http-knowledge-document-contract/journey.mjs)
