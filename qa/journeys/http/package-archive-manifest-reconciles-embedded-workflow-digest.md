# package-archive-manifest-reconciles-embedded-workflow-digest

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Read and verify the workflow payload hash embedded in the exported manifest.  
**Who:** Package operator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Open the exported ZIP and independently hash the embedded workflow definition.  
**Read back through:** HTTP + ZIP inspection  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The manifest identifies the selected workflow with an exact payload checksum and the content digest matches export metadata.

Harness: [`qa/exploratory/package-metadata-contract/journey.mjs`](../../../qa/exploratory/package-metadata-contract/journey.mjs)
