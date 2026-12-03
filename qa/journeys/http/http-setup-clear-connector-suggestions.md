# http-setup-clear-connector-suggestions

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** An empty service selection clears all connector suggestions while retaining the first-job suggestion and delivery schedule.  
**Who:** Workspace member  
**Given:** Synthetic personal settings with separate write and read credentials.  
**When:** Save baseline preferences, clear the selected field and read the result through a separate credential.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An empty service selection clears all connector suggestions while retaining the first-job suggestion and delivery schedule.

Harness: [`qa/exploratory/http-setup-preference-edits/journey.mjs`](../../../qa/exploratory/http-setup-preference-edits/journey.mjs)
