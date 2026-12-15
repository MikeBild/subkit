# mcp-product-doc-search-reports-released-chapter-digest

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** MCP document hits identify the exact localized release chapter by SHA-256 and bundle path.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Search documentation through MCP and independently reopen the served chapter bundle over HTTP.  
**Read back through:** MCP  
**Status:** automated · suite `launcher-mcp-documentation-discovery`

**Then (acceptance criteria):**

1. MCP document hits identify the exact localized release chapter by SHA-256 and bundle path.

Harness: [`qa/exploratory/mcp-documentation-discovery/journey.mjs`](../../../qa/exploratory/mcp-documentation-discovery/journey.mjs)
