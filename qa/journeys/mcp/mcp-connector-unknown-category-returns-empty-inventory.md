# mcp-connector-unknown-category-returns-empty-inventory

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** An empty category returns no connectors and a populated control category still returns its connector.  
**Who:** Workspace member  
**Given:** Synthetic connectors and two isolated workspace identities.  
**When:** Read the synthetic workspace through MCP and verify confirmation metrics and connector lists independently through Engine HTTP.  
**Read back through:** MCP and Engine HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An empty category returns no connectors and a populated control category still returns its connector.

Harness: [`qa/exploratory/mcp-connector-and-report-contracts/journey.mjs`](../../../qa/exploratory/mcp-connector-and-report-contracts/journey.mjs)
