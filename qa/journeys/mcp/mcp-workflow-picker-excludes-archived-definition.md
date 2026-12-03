# mcp-workflow-picker-excludes-archived-definition

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Archiving a workflow removes it from the MCP resource picker without removing an active neighbor.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented MCP operation and independently reopen the result.  
**Read back through:** MCP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Archiving a workflow removes it from the MCP resource picker without removing an active neighbor.

Harness: [`qa/exploratory/mcp-resource-index/journey.mjs`](../../../qa/exploratory/mcp-resource-index/journey.mjs)
