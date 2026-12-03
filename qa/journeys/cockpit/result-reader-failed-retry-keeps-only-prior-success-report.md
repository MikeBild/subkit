# result-reader-failed-retry-keeps-only-prior-success-report

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Nach einem fehlgeschlagenen Wiederholungslauf nur den früheren Erfolgsbericht lesen  
**Who:** Workspace member reopening reports  
**Given:** Signed engine, separate Cockpit member, synthetic JavaScript workflow and independent persisted execution readback.  
**When:** Read the first successful Markdown report, run the same workflow version with rejected validation after preparation, and reopen both execution IDs.  
**Read back through:** Cockpit run results, published HTTP API and isolated author and reader identities  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Only the successful run stores the published report, which stays exact after the subsequent failure.

Harness: [`qa/exploratory/published-run-results/journey.mjs`](../../../qa/exploratory/published-run-results/journey.mjs)
