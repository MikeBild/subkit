# engine-http-doc-image-matching-etag-revalidates-without-body

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Revalidate a documentation image with its server ETag without downloading the same bytes again.  
**Who:** Engine operator  
**Given:** Signed standalone Engine, isolated synthetic Managed Cloud fixture.  
**When:** Revalidate a documentation image with its server ETag without downloading the same bytes again.  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-engine-http-probe-artifacts-b`

**Then (acceptance criteria):**

1. A client presenting the current ETag gets HTTP 304 without WebP bytes, while a different ETag gets the full current image.

Harness: [`qa/exploratory/engine-http-probe-artifacts-b/journey.mjs`](../../../qa/exploratory/engine-http-probe-artifacts-b/journey.mjs)
