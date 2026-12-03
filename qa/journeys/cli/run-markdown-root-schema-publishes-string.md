# run-markdown-root-schema-publishes-string

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Publish the whole output as a Markdown report using a root media-type declaration.  
**Who:** Workflow report reader  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Declare the whole output as Markdown and reopen the execution.  
**Read back through:** HTTP + CLI  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A succeeded run with a root Markdown media type publishes its whole string output.

Harness: [`qa/exploratory/markdown-output-shapes/journey.mjs`](../../../qa/exploratory/markdown-output-shapes/journey.mjs)
