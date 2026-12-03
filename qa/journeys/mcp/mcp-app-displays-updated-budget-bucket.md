# mcp-app-displays-updated-budget-bucket

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reopen the app after a budget bucket edit without changing a neighboring app.  
**Who:** Workspace app administrator  
**Given:** Managed Cloud with a signed Engine, synthetic app configurations and independent HTTP administrator.  
**When:** Reopen the app after a budget bucket edit without changing a neighboring app.  
**Read back through:** MCP with independent HTTP readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Reopen the app after a budget bucket edit without changing a neighboring app.

Harness: [`qa/exploratory/mcp-app-readback-b/journey.mjs`](../../../qa/exploratory/mcp-app-readback-b/journey.mjs)
