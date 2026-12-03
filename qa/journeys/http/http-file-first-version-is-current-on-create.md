# http-file-first-version-is-current-on-create

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A file with no replacement already exposes exactly one current version, version one.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise a file readback operation and read it back through an independent workspace identity.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A file with no replacement already exposes exactly one current version, version one.

Harness: [`qa/exploratory/http-file-readback/journey.mjs`](../../../qa/exploratory/http-file-readback/journey.mjs)
