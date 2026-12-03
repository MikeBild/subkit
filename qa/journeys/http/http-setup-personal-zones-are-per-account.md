# http-setup-personal-zones-are-per-account

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Two people in one workspace can save and read back distinct personal notification timezones.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with a separate bearer credential and session.  
**When:** Update one setup field through HTTP and verify saved state through a separate session credential.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Two people in one workspace can save and read back distinct personal notification timezones.

Harness: [`qa/exploratory/http-spend-window-and-personal-zone/journey.mjs`](../../../qa/exploratory/http-spend-window-and-personal-zone/journey.mjs)
