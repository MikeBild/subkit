# engine-http-report-unannotated-alias-not-published

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Leave an undeclared text field named markdown in output without treating it as a report  
**Who:** Workflow report reader  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Leave an undeclared text field named markdown in output without treating it as a report  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-engine-http-rendered-report-b`

**Then (acceptance criteria):**

1. An ordinary field named markdown remains in the workflow output without becoming a report

Harness: [`qa/exploratory/engine-http-rendered-report-b/journey.mjs`](../../../qa/exploratory/engine-http-rendered-report-b/journey.mjs)
