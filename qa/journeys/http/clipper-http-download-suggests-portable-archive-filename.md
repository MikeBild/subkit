# clipper-http-download-suggests-portable-archive-filename

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The Engine download is an attachment named clipper.zip and announces the byte length of the received archive.  
**Who:** Prospective Clipper or Desktop user  
**Given:** Isolated signed Linux Engine with anonymous HTTP requests and a separately signed archive.  
**When:** Read the published archive or service descriptor and verify against an independent signed artifact or a fresh HTTP request.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The Engine download is an attachment named clipper.zip and announces the byte length of the received archive.

Harness: [`qa/exploratory/clipper-desktop-http-download-metadata/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-download-metadata/journey.mjs)
