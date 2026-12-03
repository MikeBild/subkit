# integration-connector-name-order-ignores-case

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Alphabetic integration ordering is case-insensitive and can be reversed without changing membership.  
**Who:** Workspace member  
**Given:** Synthetic connectors and two isolated workspace identities.  
**When:** Read the synthetic workspace through MCP and verify confirmation metrics and connector lists independently through Engine HTTP.  
**Read back through:** MCP and Engine HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Alphabetic integration ordering is case-insensitive and can be reversed without changing membership.

Harness: [`qa/exploratory/mcp-connector-address-and-order/journey.mjs`](../../../qa/exploratory/mcp-connector-address-and-order/journey.mjs)
