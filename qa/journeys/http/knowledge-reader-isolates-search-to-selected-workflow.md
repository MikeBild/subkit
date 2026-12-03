# knowledge-reader-isolates-search-to-selected-workflow

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Isolate knowledge search to the selected workflow  
**Who:** Workflow reader  
**Given:** Isolated signed Engine with synthetic data and independent user readback.  
**When:** Search three sources containing the same term. In a workflow, include shared guidance and that workflow's own source, with the other workflow's source excluded. Switching workflow switches the private source.  
**Read back through:** HTTP with independent user readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Search three sources containing the same term. In a workflow, include shared guidance and that workflow's own source, with the other workflow's source excluded. Switching workflow switches the private source.

Harness: [`qa/knowledge-search/scope-and-documents.mjs`](../../../qa/knowledge-search/scope-and-documents.mjs)
