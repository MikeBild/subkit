# mcp-workflow-description-clears-to-null

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Clearing a saved description removes it from MCP detail without removing the workflow.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented MCP operation and independently reopen the result.  
**Read back through:** MCP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Clearing a saved description removes it from MCP detail without removing the workflow.

Harness: [`qa/exploratory/mcp-workflow-descriptors/journey.mjs`](../../../qa/exploratory/mcp-workflow-descriptors/journey.mjs)
