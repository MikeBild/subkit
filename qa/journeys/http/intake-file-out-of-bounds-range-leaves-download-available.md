# intake-file-out-of-bounds-range-leaves-download-available

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reject a range beyond EOF and allow a subsequent full download of the same attachment.  
**Who:** Intake curator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Request a byte range starting at EOF and then download the complete attachment.  
**Read back through:** HTTP on signed Linux Engine  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A request starting at EOF returns 416 range_not_satisfiable. A fresh full download still returns the exact same bytes.

Harness: [`qa/exploratory/file-download-ranges/journey.mjs`](../../../qa/exploratory/file-download-ranges/journey.mjs)
