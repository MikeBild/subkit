# run-markdown-numeric-fallback-is-not-coerced

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Do not coerce a numeric fallback field into a human-readable report.  
**Who:** Workflow report reader  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Compare numeric and string values in the fallback field.  
**Read back through:** HTTP + CLI  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A numeric result_markdown field is not turned into report text. The same data as a string is report text.

Harness: [`qa/exploratory/markdown-output-shapes/journey.mjs`](../../../qa/exploratory/markdown-output-shapes/journey.mjs)
