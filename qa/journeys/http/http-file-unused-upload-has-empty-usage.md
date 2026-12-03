# http-file-unused-upload-has-empty-usage

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** An unattached upload exists in the file inventory but shows no workflows, conversations or other links.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise a file readback operation and read it back through an independent workspace identity.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An unattached upload exists in the file inventory but shows no workflows, conversations or other links.

Harness: [`qa/exploratory/http-file-readback/journey.mjs`](../../../qa/exploratory/http-file-readback/journey.mjs)
