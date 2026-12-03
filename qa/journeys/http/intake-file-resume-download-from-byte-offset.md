# intake-file-resume-download-from-byte-offset

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Rebuild an intake attachment byte for byte after resuming a partial download.  
**Who:** Intake curator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Download an attachment in two byte ranges and compare the reconstruction to a complete download.  
**Read back through:** HTTP on signed Linux Engine  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Download a prefix, resume at the next byte, and reconstruct the full original, even when the split lands inside a UTF-8 character.

Harness: [`qa/exploratory/file-download-ranges/journey.mjs`](../../../qa/exploratory/file-download-ranges/journey.mjs)
