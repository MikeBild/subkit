# engine-http-report-reopen-retains-distinct-final-step

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Use only the workflow output from the final step, not an earlier report-shaped intermediate result  
**Who:** Workflow report reader  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Use only the workflow output from the final step, not an earlier report-shaped intermediate result  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-engine-http-rendered-report-b`

**Then (acceptance criteria):**

1. An earlier report-shaped intermediate does not replace the final step report

Harness: [`qa/exploratory/engine-http-rendered-report-b/journey.mjs`](../../../qa/exploratory/engine-http-rendered-report-b/journey.mjs)
