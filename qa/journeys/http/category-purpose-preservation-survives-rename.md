# category-purpose-preservation-survives-rename

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Keep the manual purpose and its provenance on an explicit preserve-purpose rename.  
**Who:** Catalog curator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Rename a category with explicit purpose preservation and different replacement text.  
**Read back through:** HTTP  
**Status:** automated · suite `launcher-qa14491-http-catalog`

**Then (acceptance criteria):**

1. Renaming with preserve_purpose keeps the existing manual purpose and ownership instead of replacing it with the request text.

Harness: [`qa/http-catalog/qa14491/journey.mjs`](../../../qa/http-catalog/qa14491/journey.mjs)
