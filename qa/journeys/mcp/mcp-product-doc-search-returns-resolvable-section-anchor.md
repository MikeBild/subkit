# mcp-product-doc-search-returns-resolvable-section-anchor

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Searching for the Desktop-session duration section yields its section anchor, which also exists in the HTTP documentation bundle.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Search documentation through MCP and independently reopen the served chapter bundle over HTTP.  
**Read back through:** MCP  
**Status:** automated · suite `launcher-mcp-documentation-discovery`

**Then (acceptance criteria):**

1. Searching for the Desktop-session duration section yields its section anchor, which also exists in the HTTP documentation bundle.

Harness: [`qa/exploratory/mcp-documentation-discovery/journey.mjs`](../../../qa/exploratory/mcp-documentation-discovery/journey.mjs)
