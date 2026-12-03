# integration-catalog-category-counts-cover-full-inventory

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A one-row integration page still returns complete category counts that agree with separate MCP lists.  
**Who:** Workspace member  
**Given:** Synthetic connectors and two isolated workspace identities.  
**When:** Read the synthetic workspace through MCP and verify confirmation metrics and connector lists independently through Engine HTTP.  
**Read back through:** MCP and Engine HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A one-row integration page still returns complete category counts that agree with separate MCP lists.

Harness: [`qa/exploratory/mcp-integration-environment-and-counts/journey.mjs`](../../../qa/exploratory/mcp-integration-environment-and-counts/journey.mjs)
