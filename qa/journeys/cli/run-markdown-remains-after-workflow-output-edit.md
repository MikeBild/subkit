# run-markdown-remains-after-workflow-output-edit

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reopen the original saved report after editing the workflow output.  
**Who:** Workspace member reopening run reports  
**Given:** Isolated signed v13.1.2 Linux Engine and PostgreSQL in Managed Cloud; synthetic author and independent member reader.  
**When:** Run, replace the report workflow definition, rerun, then reopen the first execution over HTTP and CLI.  
**Read back through:** HTTP and signed CLI  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A successful report is stored once and remains byte-identical after the workflow changes and runs again.

Harness: [`qa/exploratory/report-persistence-contract/journey.mjs`](../../../qa/exploratory/report-persistence-contract/journey.mjs)
