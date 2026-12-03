# knowledge-reader-pages-chunks-within-a-selected-document

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Page through a selected Markdown document in a bundle  
**Who:** Knowledge reader  
**Given:** Isolated signed Engine with synthetic data and independent user readback.  
**When:** Read a selected bundle document as paginated chunks, reconstruct the returned order without duplicates, and exclude a different document from every filtered page.  
**Read back through:** HTTP with independent user readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Read a selected bundle document as paginated chunks, reconstruct the returned order without duplicates, and exclude a different document from every filtered page.

Harness: [`qa/knowledge-search/scope-and-documents.mjs`](../../../qa/knowledge-search/scope-and-documents.mjs)
