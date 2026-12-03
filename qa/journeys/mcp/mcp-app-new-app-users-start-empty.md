# mcp-app-new-app-users-start-empty

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Read zero signed-in users and no last-seen time after creating an app.  
**Who:** Workspace app administrator  
**Given:** Managed Cloud with a signed Engine, synthetic app configurations and independent HTTP administrator.  
**When:** Read zero signed-in users and no last-seen time after creating an app.  
**Read back through:** MCP with independent HTTP readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Read zero signed-in users and no last-seen time after creating an app.

Harness: [`qa/exploratory/mcp-app-readback-b/journey.mjs`](../../../qa/exploratory/mcp-app-readback-b/journey.mjs)
