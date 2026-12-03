# http-task-description-search-reopens-localized-definition

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Find a task by a localized phrase existing only in its saved description and reopen the exact definition.  
**Who:** Task operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Find a task by a localized phrase existing only in its saved description and reopen the exact definition.  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-engine-http-task-catalog-b`

**Then (acceptance criteria):**

1. An exact localized phrase that only exists in a description finds its task, not an unrelated control.

Harness: [`qa/exploratory/engine-http-task-catalog-b/journey.mjs`](../../../qa/exploratory/engine-http-task-catalog-b/journey.mjs)
