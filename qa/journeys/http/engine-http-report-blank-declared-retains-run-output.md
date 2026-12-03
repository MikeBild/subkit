# engine-http-report-blank-declared-retains-run-output

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Treat whitespace-only declared report as absent without altering workflow output  
**Who:** Workflow report reader  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Treat whitespace-only declared report as absent without altering workflow output  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-engine-http-rendered-report-b`

**Then (acceptance criteria):**

1. A blank declared report is absent while the original workflow output is unchanged

Harness: [`qa/exploratory/engine-http-rendered-report-b/journey.mjs`](../../../qa/exploratory/engine-http-rendered-report-b/journey.mjs)
