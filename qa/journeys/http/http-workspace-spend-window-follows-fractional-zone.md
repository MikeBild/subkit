# http-workspace-spend-window-follows-fractional-zone

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The monthly spend interval starts at the workspace’s local midnight and uses an exclusive next-month boundary.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with a separate bearer credential and session.  
**When:** Update one setup field through HTTP and verify saved state through a separate session credential.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The monthly spend interval starts at the workspace’s local midnight and uses an exclusive next-month boundary.

Harness: [`qa/exploratory/http-spend-window-and-personal-zone/journey.mjs`](../../../qa/exploratory/http-spend-window-and-personal-zone/journey.mjs)
