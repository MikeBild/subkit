# files-empty-metadata-patch-preserves-record

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reject an empty file metadata patch and verify a later valid change succeeds.  
**Who:** Intake curator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Send an empty metadata patch, then submit a valid description edit.  
**Read back through:** HTTP on signed Linux Engine  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An empty PATCH returns 400 bad_request without changing a file. A subsequent nonempty metadata edit is independently readable.

Harness: [`qa/exploratory/file-metadata-validation/journey.mjs`](../../../qa/exploratory/file-metadata-validation/journey.mjs)
