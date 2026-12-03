# mcp-workflow-list-empty-category-has-no-continuation

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** An empty category returns zero total and no continuation even when an explicit page is requested.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented MCP operation and independently reopen the result.  
**Read back through:** MCP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An empty category returns zero total and no continuation even when an explicit page is requested.

Harness: [`qa/exploratory/mcp-workflow-descriptors/journey.mjs`](../../../qa/exploratory/mcp-workflow-descriptors/journey.mjs)
