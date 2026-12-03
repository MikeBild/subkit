# http-task-catalog-pause-filter-reconciles-resumed-sibling

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Pause and resume one task through HTTP while its active catalog row stays visible as paused and a sibling remains unchanged.  
**Who:** Task operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Pause and resume one task through HTTP while its active catalog row stays visible as paused and a sibling remains unchanged.  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-engine-http-task-catalog-b`

**Then (acceptance criteria):**

1. A paused task remains visible as active, with an explicit pause marker. Resuming clears its marker independently of a sibling.

Harness: [`qa/exploratory/engine-http-task-catalog-b/journey.mjs`](../../../qa/exploratory/engine-http-task-catalog-b/journey.mjs)
