# engine-http-report-media-type-case-insensitive

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Recognize the declared Markdown media type regardless of letter case  
**Who:** Workflow report reader  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Recognize the declared Markdown media type regardless of letter case  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-engine-http-rendered-report-b`

**Then (acceptance criteria):**

1. The declared Markdown media type is matched independently of letter case

Harness: [`qa/exploratory/engine-http-rendered-report-b/journey.mjs`](../../../qa/exploratory/engine-http-rendered-report-b/journey.mjs)
