# desktop-http-file-size-counts-utf8-bytes

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The attachment size for text with multibyte characters is the count of uploaded bytes, not text characters.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The attachment size for text with multibyte characters is the count of uploaded bytes, not text characters.

Harness: [`qa/exploratory/clipper-desktop-http-attachment-details/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-attachment-details/journey.mjs)
