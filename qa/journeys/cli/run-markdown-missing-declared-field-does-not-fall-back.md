# run-markdown-missing-declared-field-does-not-fall-back

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Do not substitute the name-based field when an optional explicitly marked field is absent.  
**Who:** Workflow report reader  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Omit a marked optional field while supplying the name-based fallback.  
**Read back through:** HTTP + CLI  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. When a marked optional field is omitted, the fallback name cannot substitute for the declared source.

Harness: [`qa/exploratory/markdown-output-shapes/journey.mjs`](../../../qa/exploratory/markdown-output-shapes/journey.mjs)
