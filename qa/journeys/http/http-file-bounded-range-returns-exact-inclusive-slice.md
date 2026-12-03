# http-file-bounded-range-returns-exact-inclusive-slice

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A closed byte range returns precisely its inclusive endpoints and range headers, leaving the full download unchanged.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise a file readback operation and read it back through an independent workspace identity.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A closed byte range returns precisely its inclusive endpoints and range headers, leaving the full download unchanged.

Harness: [`qa/exploratory/http-file-readback/journey.mjs`](../../../qa/exploratory/http-file-readback/journey.mjs)
