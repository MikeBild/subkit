# integration-connector-description-search-reconciles-mcp-detail

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A description-only keyword selects the intended integration and the same description is readable via MCP detail.  
**Who:** Workspace member  
**Given:** Synthetic connectors and two isolated workspace identities.  
**When:** Read the synthetic workspace through MCP and verify confirmation metrics and connector lists independently through Engine HTTP.  
**Read back through:** MCP and Engine HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A description-only keyword selects the intended integration and the same description is readable via MCP detail.

Harness: [`qa/exploratory/mcp-integration-catalog-discovery/journey.mjs`](../../../qa/exploratory/mcp-integration-catalog-discovery/journey.mjs)
