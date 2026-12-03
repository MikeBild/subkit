# integration-connector-search-by-url-path

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A keyword present only in a connector URL selects that connector, whose URL can be independently read in MCP.  
**Who:** Workspace member  
**Given:** Synthetic connectors and two isolated workspace identities.  
**When:** Read the synthetic workspace through MCP and verify confirmation metrics and connector lists independently through Engine HTTP.  
**Read back through:** MCP and Engine HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A keyword present only in a connector URL selects that connector, whose URL can be independently read in MCP.

Harness: [`qa/exploratory/mcp-connector-address-and-order/journey.mjs`](../../../qa/exploratory/mcp-connector-address-and-order/journey.mjs)
