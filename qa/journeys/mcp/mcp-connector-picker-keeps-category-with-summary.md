# mcp-connector-picker-keeps-category-with-summary

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Connector picker entries label the category without replacing the integration’s saved summary.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented MCP operation and independently reopen the result.  
**Read back through:** MCP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Connector picker entries label the category without replacing the integration’s saved summary.

Harness: [`qa/exploratory/mcp-resource-index/journey.mjs`](../../../qa/exploratory/mcp-resource-index/journey.mjs)
