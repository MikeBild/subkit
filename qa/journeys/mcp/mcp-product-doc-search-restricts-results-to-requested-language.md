# mcp-product-doc-search-restricts-results-to-requested-language

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A German search returns only German hits and an English search only English hits, with titles from the independently served documentation.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Search documentation through MCP and independently reopen the served chapter bundle over HTTP.  
**Read back through:** MCP  
**Status:** automated · suite `launcher-mcp-documentation-discovery`

**Then (acceptance criteria):**

1. A German search returns only German hits and an English search only English hits, with titles from the independently served documentation.

Harness: [`qa/exploratory/mcp-documentation-discovery/journey.mjs`](../../../qa/exploratory/mcp-documentation-discovery/journey.mjs)
