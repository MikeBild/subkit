# desktop-http-filename-boundary-without-partial-collection

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A 255-character Unicode filename becomes the default title and original filename. A 256-character filename leaves the inbox unchanged.  
**Who:** Clipper collector or Desktop inbox user  
**Given:** Signed Engine in isolated Managed Cloud with synthetic Clipper and Desktop HTTP payloads.  
**When:** A 255-character Unicode filename becomes the default title and original filename. A 256-character filename leaves the inbox unchanged.  
**Read back through:** HTTP  
**Status:** automated · suite `launcher-clipper-desktop-http-snapshot-attachment-b`

**Then (acceptance criteria):**

1. A 255-character Unicode filename becomes the default title and original filename. A 256-character filename leaves the inbox unchanged.

Harness: [`qa/exploratory/clipper-desktop-http-snapshot-attachment-b/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-snapshot-attachment-b/journey.mjs)
