# engine-http-knowledge-catalog-intersects-status-scope-and-category

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Compare all three catalog selectors against a neighboring source for each dimension.  
**Who:** Knowledge maintainer  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Compare all three catalog selectors against a neighboring source for each dimension.  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-engine-http-knowledge-content-b`

**Then (acceptance criteria):**

1. Filtering by category, scope and status covers their intersection while a separate control matches each omitted filter.

Harness: [`qa/exploratory/engine-http-knowledge-content-b/journey.mjs`](../../../qa/exploratory/engine-http-knowledge-content-b/journey.mjs)
