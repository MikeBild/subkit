# intake-text-file-keeps-crlf-line-endings

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Preserve CRLF and the trailing line break in the text item and in the downloadable original.  
**Who:** Intake curator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Upload a plain-text file with CRLF and a trailing newline, then reopen the result and download the original.  
**Read back through:** HTTP on signed Linux Engine  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Text with CRLF retains the line breaks and trailing newline in the item and original download.

Harness: [`qa/exploratory/intake-text-fidelity/journey.mjs`](../../../qa/exploratory/intake-text-fidelity/journey.mjs)
