# mcp-connector-rename-retains-identity

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Renaming a synthetic connector changes its display name across MCP and HTTP while retaining its connector ID and slug.  
**Who:** Integration operator  
**Given:** Synthetic workflows and independent HTTP reader in an isolated signed Engine.  
**When:** Read synthetic workflow and connector details through MCP and confirm them through HTTP.  
**Read back through:** MCP  
**Status:** automated · suite `launcher-mcp-integration-detail`

**Then (acceptance criteria):**

1. Renaming a synthetic connector changes its display name across MCP and HTTP while retaining its connector ID and slug.

Harness: [`qa/exploratory/mcp-integration-detail/journey.mjs`](../../../qa/exploratory/mcp-integration-detail/journey.mjs)
