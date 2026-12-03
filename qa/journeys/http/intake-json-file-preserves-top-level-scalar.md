# intake-json-file-preserves-top-level-scalar

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Collect a valid top-level JSON string with unchanged text and bytes.  
**Who:** Intake curator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Collect a top-level JSON string and read it from another identity.  
**Read back through:** HTTP on signed Linux Engine  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Valid JSON consisting of one string is collected with its exact item text and original bytes.

Harness: [`qa/exploratory/intake-json-values/journey.mjs`](../../../qa/exploratory/intake-json-values/journey.mjs)
