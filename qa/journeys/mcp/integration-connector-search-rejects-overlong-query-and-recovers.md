# integration-connector-search-rejects-overlong-query-and-recovers

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Connector search refuses a query beyond 200 characters and a corrected query returns the expected integration.  
**Who:** Workspace member  
**Given:** Synthetic connectors and two isolated workspace identities.  
**When:** Read the synthetic workspace through MCP and verify confirmation metrics and connector lists independently through Engine HTTP.  
**Read back through:** MCP and Engine HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Connector search refuses a query beyond 200 characters and a corrected query returns the expected integration.

Harness: [`qa/exploratory/mcp-connector-description-and-query/journey.mjs`](../../../qa/exploratory/mcp-connector-description-and-query/journey.mjs)
