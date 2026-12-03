# package-preview-upload-and-stored-reference-agree

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Preview the same unchanged archive through both supported inputs and compare plans.  
**Who:** Package operator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Preview the same bytes by multipart upload and by stored archive reference.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Both input forms calculate the same plan and plan digest when archive bytes and the target are unchanged.

Harness: [`qa/exploratory/package-archive-contract/journey.mjs`](../../../qa/exploratory/package-archive-contract/journey.mjs)
