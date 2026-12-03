# engine-http-report-parallel-run-readback

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reopen two simultaneously generated reports by their own execution IDs  
**Who:** Workflow report reader  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Reopen two simultaneously generated reports by their own execution IDs  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-engine-http-rendered-report-b`

**Then (acceptance criteria):**

1. Parallel executions retain distinct Markdown reports under their own run IDs

Harness: [`qa/exploratory/engine-http-rendered-report-b/journey.mjs`](../../../qa/exploratory/engine-http-rendered-report-b/journey.mjs)
