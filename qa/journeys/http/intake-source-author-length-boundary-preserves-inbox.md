# intake-source-author-length-boundary-preserves-inbox

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Save the full author at the documented boundary and reject a longer author without adding an inbox item.  
**Who:** Intake curator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Capture a source with a 1,000-character author and submit a second capture with a 1,001-character author.  
**Read back through:** HTTP on signed Linux Engine  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An author of 1,000 characters is retained verbatim. A 1,001-character author returns 400 bad_request and adds no item.

Harness: [`qa/exploratory/intake-source-contract/journey.mjs`](../../../qa/exploratory/intake-source-contract/journey.mjs)
