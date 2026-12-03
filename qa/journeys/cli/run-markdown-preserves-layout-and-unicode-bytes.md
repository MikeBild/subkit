# run-markdown-preserves-layout-and-unicode-bytes

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Preserve the exact Unicode and line breaks of a short Markdown report across reads.  
**Who:** Workflow report reader  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Read a short report containing CRLF and combining marks.  
**Read back through:** HTTP + CLI  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A short report preserves leading indentation, CRLF, combining marks and final newline on independent reads.

Harness: [`qa/exploratory/markdown-output-shapes/journey.mjs`](../../../qa/exploratory/markdown-output-shapes/journey.mjs)
