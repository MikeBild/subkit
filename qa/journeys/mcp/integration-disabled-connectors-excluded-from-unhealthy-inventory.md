# integration-disabled-connectors-excluded-from-unhealthy-inventory

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The combined disabled and operational-health filters return an empty list while preserving the connector in inventory.  
**Who:** Workspace member  
**Given:** Synthetic connectors and two isolated workspace identities.  
**When:** Read the synthetic workspace through MCP and verify confirmation metrics and connector lists independently through Engine HTTP.  
**Read back through:** MCP and Engine HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The combined disabled and operational-health filters return an empty list while preserving the connector in inventory.

Harness: [`qa/exploratory/mcp-connector-and-report-contracts/journey.mjs`](../../../qa/exploratory/mcp-connector-and-report-contracts/journey.mjs)
