# engine-http-doc-image-version-selects-immutable-cache

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Verify that only the content-addressed version of a documentation image advertises immutable caching.  
**Who:** Engine operator  
**Given:** Signed standalone Engine, isolated synthetic Managed Cloud fixture.  
**When:** Verify that only the content-addressed version of a documentation image advertises immutable caching.  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-engine-http-probe-artifacts-b`

**Then (acceptance criteria):**

1. Only the matching content version uses immutable caching; an outdated or omitted version receives a short cache lifetime.

Harness: [`qa/exploratory/engine-http-probe-artifacts-b/journey.mjs`](../../../qa/exploratory/engine-http-probe-artifacts-b/journey.mjs)
