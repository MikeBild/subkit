# integration-connector-invalid-environment-filter-recovers

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A misspelled environment is refused, and the corrected filter reads the same integration.  
**Who:** Workspace member  
**Given:** Synthetic connectors and two isolated workspace identities.  
**When:** Read the synthetic workspace through MCP and verify confirmation metrics and connector lists independently through Engine HTTP.  
**Read back through:** MCP and Engine HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A misspelled environment is refused, and the corrected filter reads the same integration.

Harness: [`qa/exploratory/mcp-connector-and-report-contracts/journey.mjs`](../../../qa/exploratory/mcp-connector-and-report-contracts/journey.mjs)
