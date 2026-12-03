# intake-file-empty-upload-retains-both-inventories

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reject an empty attachment payload and permit recovery with a nonempty file.  
**Who:** Intake curator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Submit an empty attachment, then retry with nonempty content.  
**Read back through:** HTTP on signed Linux Engine  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An empty payload returns 400 bad_request and creates neither a file nor an intake item. A nonempty replacement is accepted.

Harness: [`qa/exploratory/intake-file-inputs/journey.mjs`](../../../qa/exploratory/intake-file-inputs/journey.mjs)
