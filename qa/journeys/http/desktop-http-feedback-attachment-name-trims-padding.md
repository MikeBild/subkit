# desktop-http-feedback-attachment-name-trims-padding

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** An attachment with a padded name appears under its trimmed filename and retains its original bytes.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An attachment with a padded name appears under its trimmed filename and retains its original bytes.

Harness: [`qa/exploratory/desktop-http-feedback-readback/journey.mjs`](../../../qa/exploratory/desktop-http-feedback-readback/journey.mjs)
