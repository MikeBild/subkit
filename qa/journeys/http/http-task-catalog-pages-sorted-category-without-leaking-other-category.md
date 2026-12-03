# http-task-catalog-pages-sorted-category-without-leaking-other-category

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reconstruct the selected task category through title-sorted HTTP pages without including the other category.  
**Who:** Task operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Reconstruct the selected task category through title-sorted HTTP pages without including the other category.  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-engine-http-task-catalog-b`

**Then (acceptance criteria):**

1. The HTTP list paginates a name-sorted category and its total excludes a task in another category.

Harness: [`qa/exploratory/engine-http-task-catalog-b/journey.mjs`](../../../qa/exploratory/engine-http-task-catalog-b/journey.mjs)
