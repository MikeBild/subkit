# clipper-http-download-matches-independent-signed-archive-bytes

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The Clipper download header matches its archive bytes, and the bytes match the separate signed release asset.  
**Who:** Prospective Clipper or Desktop user  
**Given:** Isolated signed Linux Engine with anonymous HTTP requests and a separately signed archive.  
**When:** Read the published archive or service descriptor and verify against an independent signed artifact or a fresh HTTP request.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The Clipper download header matches its archive bytes, and the bytes match the separate signed release asset.

Harness: [`qa/exploratory/clipper-desktop-http-distribution/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-distribution/journey.mjs)
