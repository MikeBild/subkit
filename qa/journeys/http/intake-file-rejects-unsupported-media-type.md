# intake-file-rejects-unsupported-media-type

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reject a file outside the supported formats and retain the inbox and file inventory.  
**Who:** Intake curator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Upload a valid text control, then upload a file with an unsupported media type.  
**Read back through:** HTTP on signed Linux Engine  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An unsupported media type returns 422 unsupported_file_type and adds neither an inbox item nor a file. A valid text control is collected.

Harness: [`qa/exploratory/intake-file-types/journey.mjs`](../../../qa/exploratory/intake-file-types/journey.mjs)
