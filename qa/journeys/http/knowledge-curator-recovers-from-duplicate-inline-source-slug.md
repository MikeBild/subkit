# knowledge-curator-recovers-from-duplicate-inline-source-slug

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Recover from a duplicate inline source slug  
**Who:** Curator  
**Given:** Isolated signed Engine with synthetic data and independent user readback.  
**When:** Receive the documented slug collision when adding a distinct inline source to an occupied slug, independently verify the original text and index survive, and retry under a free slug.  
**Read back through:** HTTP with independent user readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Receive the documented slug collision when adding a distinct inline source to an occupied slug, independently verify the original text and index survive, and retry under a free slug.

Harness: [`qa/knowledge-search/scope-and-documents.mjs`](../../../qa/knowledge-search/scope-and-documents.mjs)
