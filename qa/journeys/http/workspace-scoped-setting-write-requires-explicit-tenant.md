# workspace-scoped-setting-write-requires-explicit-tenant

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Require the workspace target for a scoped overlay write  
**Who:** Workspace administrator  
**Given:** Managed Cloud signed Linux Engine, disposable Compose project and synthetic accounts.  
**When:** A scoped writer must name their workspace before saving an overlay, and an omitted tenant can neither change the workspace nor the engine default.  
**Read back through:** HTTP with scoped credential and independent operator read  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A scoped settings writer can save the overlay with an explicit tenant. Omitting the tenant returns HTTP 403 operator_required and leaves the workspace and engine values unchanged.

Harness: [`qa/exploratory/settings-round4/journey.mjs`](../../../qa/exploratory/settings-round4/journey.mjs)
