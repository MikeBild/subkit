# desktop-http-png-attachment-keeps-image-bytes

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Collecting a PNG provides a readable text summary and an independently downloadable, byte-identical image.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Collecting a PNG provides a readable text summary and an independently downloadable, byte-identical image.

Harness: [`qa/exploratory/clipper-desktop-http-attachment-details/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-attachment-details/journey.mjs)
