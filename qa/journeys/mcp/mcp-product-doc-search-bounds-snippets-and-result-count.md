# mcp-product-doc-search-bounds-snippets-and-result-count

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The MCP result cap is honored and snippets are excerpts of the served chapter, not full chapters.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Search documentation through MCP and independently reopen the served chapter bundle over HTTP.  
**Read back through:** MCP  
**Status:** automated · suite `launcher-mcp-documentation-discovery`

**Then (acceptance criteria):**

1. The MCP result cap is honored and snippets are excerpts of the served chapter, not full chapters.

Harness: [`qa/exploratory/mcp-documentation-discovery/journey.mjs`](../../../qa/exploratory/mcp-documentation-discovery/journey.mjs)
