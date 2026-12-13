# mcp-connector-doc-search-requires-connector-context

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** An unbound connector-doc search asks for a connector, while an explicit product-doc search still works without a connector.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Search documentation through MCP and independently reopen the served chapter bundle over HTTP.  
**Read back through:** MCP  
**Status:** automated · suite `launcher-mcp-documentation-discovery`

**Then (acceptance criteria):**

1. An unbound connector-doc search asks for a connector, while an explicit product-doc search still works without a connector.

Harness: [`qa/exploratory/mcp-documentation-discovery/journey.mjs`](../../../qa/exploratory/mcp-documentation-discovery/journey.mjs)
