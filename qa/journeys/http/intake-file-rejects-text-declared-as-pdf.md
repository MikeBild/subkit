# intake-file-rejects-text-declared-as-pdf

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reject ordinary text submitted as a PDF and allow the same bytes with the correct media type.  
**Who:** Intake curator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Upload ordinary text labeled as PDF, then correct the media type to text/plain.  
**Read back through:** HTTP on signed Linux Engine  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Ordinary UTF-8 text labeled PDF returns 422 content_type_mismatch and leaves both inventories unchanged. Correcting the declaration allows collection.

Harness: [`qa/exploratory/intake-file-types/journey.mjs`](../../../qa/exploratory/intake-file-types/journey.mjs)
