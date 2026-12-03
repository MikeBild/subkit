# knowledge-curator-appends-a-new-document-without-replacing-the-original

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Append a document while preserving the original Markdown  
**Who:** Curator  
**Given:** Isolated signed Engine with synthetic data and independent user readback.  
**When:** Append a new Markdown document to a versioned source. A member reads both original and new content and finds each under its own search term.  
**Read back through:** HTTP with independent user readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Append a new Markdown document to a versioned source. A member reads both original and new content and finds each under its own search term.

Harness: [`qa/knowledge-search/scope-and-documents.mjs`](../../../qa/knowledge-search/scope-and-documents.mjs)
