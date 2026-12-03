# package-preview-wrong-multipart-field-creates-no-archive

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reject a missing archive part without storing a file, then recover with the documented field.  
**Who:** Package operator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Send an untracked valid archive with the wrong form field, read the inventory, then retry with the right field.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An unrecognized form part returns bad_request without creating a file; the documented archive part recovers.

Harness: [`qa/exploratory/package-form-fresh-archive/journey.mjs`](../../../qa/exploratory/package-form-fresh-archive/journey.mjs)
