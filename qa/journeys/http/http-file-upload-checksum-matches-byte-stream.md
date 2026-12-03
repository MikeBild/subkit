# http-file-upload-checksum-matches-byte-stream

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A retrieved file advertises the SHA-256 of its actual byte stream, including multibyte text.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise a file readback operation and read it back through an independent workspace identity.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A retrieved file advertises the SHA-256 of its actual byte stream, including multibyte text.

Harness: [`qa/exploratory/http-file-readback/journey.mjs`](../../../qa/exploratory/http-file-readback/journey.mjs)
