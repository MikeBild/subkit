# http-setup-clear-first-job-preserves-other-preferences

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Explicit null clears the first-job suggestion while the selected services and delivery schedule remain intact.  
**Who:** Workspace member  
**Given:** Synthetic personal settings with separate write and read credentials.  
**When:** Save baseline preferences, clear the selected field and read the result through a separate credential.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Explicit null clears the first-job suggestion while the selected services and delivery schedule remain intact.

Harness: [`qa/exploratory/http-setup-preference-edits/journey.mjs`](../../../qa/exploratory/http-setup-preference-edits/journey.mjs)
