# intake-file-filename-boundary-keeps-accepted-attachment

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Save a 255-character filename and reject a longer one without creating intake or file records.  
**Who:** Intake curator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Collect an attachment with a 255-character filename and try a second file at 256 characters.  
**Read back through:** HTTP on signed Linux Engine  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A 255-character filename is retained. A 256-character filename returns 400 bad_request without changing either inventory.

Harness: [`qa/exploratory/intake-file-inputs/journey.mjs`](../../../qa/exploratory/intake-file-inputs/journey.mjs)
