# integration-environment-filter-selects-independent-mcp-detail

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The production filter selects only the production integration, and MCP detail reports the same environment.  
**Who:** Workspace member  
**Given:** Synthetic connectors and two isolated workspace identities.  
**When:** Read the synthetic workspace through MCP and verify confirmation metrics and connector lists independently through Engine HTTP.  
**Read back through:** MCP and Engine HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The production filter selects only the production integration, and MCP detail reports the same environment.

Harness: [`qa/exploratory/mcp-integration-environment-and-counts/journey.mjs`](../../../qa/exploratory/mcp-integration-environment-and-counts/journey.mjs)
