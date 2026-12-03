# clipper-http-download-exact-engine-version

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Download the Clipper archive for the running Engine  
**Who:** Web Clipper installer  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Download the Engine installer without authentication and inspect the ZIP manifest against the signature-verified release archive.  
**Read back through:** Engine HTTP with an independent release archive or member HTTP readback  
**Status:** automated · suite `launcher-clipper-desktop-http`

**Then (acceptance criteria):**

1. Web Clipper guide lines 31–43 and installer OpenAPI route lines 39–50: download the bundled extension for the running Engine and verify its checksum.

Harness: [`qa/exploratory/clipper-desktop-http/journey.mjs`](../../../qa/exploratory/clipper-desktop-http/journey.mjs)
