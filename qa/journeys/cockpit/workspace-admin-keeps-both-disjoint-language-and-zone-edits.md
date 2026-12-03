# workspace-admin-keeps-both-disjoint-language-and-zone-edits

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Keep two administrators’ disjoint workspace edits  
**Who:** Workspace administrator  
**Given:** Managed Cloud signed Linux Engine, disposable Compose project and synthetic accounts.  
**When:** Two administrators concurrently change different workspace fields and both their independent changes remain visible.  
**Read back through:** HTTP from two administrators and Cockpit readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Disjoint partial updates from two administrators both return HTTP 200. An independent uncached read sees both the new time zone and the new language while the workspace name stays unchanged.

Harness: [`qa/exploratory/settings-round3/journey.mjs`](../../../qa/exploratory/settings-round3/journey.mjs)
