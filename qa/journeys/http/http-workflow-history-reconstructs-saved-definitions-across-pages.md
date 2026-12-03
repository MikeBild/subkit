# http-workflow-history-reconstructs-saved-definitions-across-pages

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reconstruct saved workflow definitions across pages  
**Who:** Workflow author and catalog reader  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Save four workflow revisions, then read the workflow history as a separate member.  
**Read back through:** Engine HTTP with independent member HTTP readback  
**Status:** automated · suite `launcher-http-workflow-inventory-history`

**Then (acceptance criteria):**

1. Workflow history OpenAPI route lines 36–56: pages return stored definitions, newest first, and keep the full total.

Harness: [`qa/exploratory/http-workflow-inventory-history/journey.mjs`](../../../qa/exploratory/http-workflow-inventory-history/journey.mjs)
