# mcp-connector-picker-forgets-deleted-destination

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A removed integration stops appearing in the resource picker while its sibling remains discoverable.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented MCP operation and independently reopen the result.  
**Read back through:** MCP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A removed integration stops appearing in the resource picker while its sibling remains discoverable.

Harness: [`qa/exploratory/mcp-resource-index/journey.mjs`](../../../qa/exploratory/mcp-resource-index/journey.mjs)
