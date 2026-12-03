# http-file-history-keeps-original-name-and-media-type

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Replacing content with a different filename and media type leaves the original filename and media type in history.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise a file readback operation and read it back through an independent workspace identity.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Replacing content with a different filename and media type leaves the original filename and media type in history.

Harness: [`qa/exploratory/http-file-readback/journey.mjs`](../../../qa/exploratory/http-file-readback/journey.mjs)
