# intake-explicit-snapshot-separates-original-and-working-content

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Preserve a separately supplied original while saving edited title and body at collection time.  
**Who:** Intake curator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Collect edited text and provide a separate original title and body.  
**Read back through:** HTTP on signed Linux Engine  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An explicitly supplied original title and body remain separate from edited working text at collection time.

Harness: [`qa/exploratory/intake-review-inputs/journey.mjs`](../../../qa/exploratory/intake-review-inputs/journey.mjs)
