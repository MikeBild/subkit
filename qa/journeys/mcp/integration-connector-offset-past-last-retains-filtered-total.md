# integration-connector-offset-past-last-retains-filtered-total

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** An empty page beyond the last filtered integration still reports the correct total.  
**Who:** Workspace member  
**Given:** Synthetic connectors and two isolated workspace identities.  
**When:** Read the synthetic workspace through MCP and verify confirmation metrics and connector lists independently through Engine HTTP.  
**Read back through:** MCP and Engine HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An empty page beyond the last filtered integration still reports the correct total.

Harness: [`qa/exploratory/mcp-integration-catalog-discovery/journey.mjs`](../../../qa/exploratory/mcp-integration-catalog-discovery/journey.mjs)
