# desktop-http-oversized-file-annotation-leaves-no-attachment

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** An over-limit annotation rejects file collection without creating an item or file; the same bytes can be collected after correction.  
**Who:** Clipper collector or Desktop inbox user  
**Given:** Signed Engine in isolated Managed Cloud with synthetic Clipper and Desktop HTTP payloads.  
**When:** An over-limit annotation rejects file collection without creating an item or file; the same bytes can be collected after correction.  
**Read back through:** HTTP  
**Status:** automated · suite `launcher-clipper-desktop-http-snapshot-attachment-b`

**Then (acceptance criteria):**

1. An over-limit annotation rejects file collection without creating an item or file; the same bytes can be collected after correction.

Harness: [`qa/exploratory/clipper-desktop-http-snapshot-attachment-b/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-snapshot-attachment-b/journey.mjs)
