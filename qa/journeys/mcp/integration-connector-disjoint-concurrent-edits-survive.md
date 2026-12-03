# integration-connector-disjoint-concurrent-edits-survive

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Concurrent partial edits to name and description both persist across HTTP and MCP.  
**Who:** Workspace member  
**Given:** Synthetic connectors and two isolated workspace identities.  
**When:** Read the synthetic workspace through MCP and verify confirmation metrics and connector lists independently through Engine HTTP.  
**Read back through:** MCP and Engine HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Concurrent partial edits to name and description both persist across HTTP and MCP.

Harness: [`qa/exploratory/mcp-connector-and-report-contracts/journey.mjs`](../../../qa/exploratory/mcp-connector-and-report-contracts/journey.mjs)
