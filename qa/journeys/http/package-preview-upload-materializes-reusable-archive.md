# package-preview-upload-materializes-reusable-archive

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reopen the archive identifier returned by a multipart preview and recover the uploaded bytes.  
**Who:** Package operator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Download the archive referred to by multipart preview.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The archive identifier from multipart preview is usable for an independent HTTP download of the original bytes.

Harness: [`qa/exploratory/package-archive-contract/journey.mjs`](../../../qa/exploratory/package-archive-contract/journey.mjs)
