# execution-history-preserves-original-start-channel

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Find CLI and direct HTTP runs by recorded launch channel in the same workflow history.  
**Who:** Workflow operator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Launch through CLI and HTTP and read history by source.  
**Read back through:** HTTP + CLI  
**Status:** automated · suite `launcher-qa14500-cli`

**Then (acceptance criteria):**

1. A workflow history retains the original CLI and API channels and separates their runs when filtered.

Harness: [`qa/cli/qa14500/cases.mjs`](../../../qa/cli/qa14500/cases.mjs)
