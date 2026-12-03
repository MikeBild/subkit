# run-markdown-nested-field-is-not-promoted

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Exclude nested Markdown declarations and nested fallback names from the run report.  
**Who:** Workflow report reader  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Compare a nested declaration with a top-level fallback field.  
**Read back through:** HTTP + CLI  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A declaration and fallback name nested beneath a detail object do not create a top-level report.

Harness: [`qa/exploratory/markdown-output-shapes/journey.mjs`](../../../qa/exploratory/markdown-output-shapes/journey.mjs)
