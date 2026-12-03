# engine-http-doc-image-missing-address-recovers-with-current-image

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Get a non-cacheable missing-image response and recover using a valid published screenshot address.  
**Who:** Engine operator  
**Given:** Signed standalone Engine, isolated synthetic Managed Cloud fixture.  
**When:** Get a non-cacheable missing-image response and recover using a valid published screenshot address.  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-engine-http-probe-artifacts-b`

**Then (acceptance criteria):**

1. An unavailable documentation screenshot returns a non-cacheable text 404, then a known published screenshot returns actual WebP bytes.

Harness: [`qa/exploratory/engine-http-probe-artifacts-b/journey.mjs`](../../../qa/exploratory/engine-http-probe-artifacts-b/journey.mjs)
