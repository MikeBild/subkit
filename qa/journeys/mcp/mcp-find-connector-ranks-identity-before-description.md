# mcp-find-connector-ranks-identity-before-description

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A connector matching the search in its name ranks ahead of a connector matching only in its description.  
**Who:** Integration operator  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Use MCP and independently reopen the integration through Engine HTTP.  
**Read back through:** MCP  
**Status:** automated · suite `launcher-mcp-connector-ranking`

**Then (acceptance criteria):**

1. A connector matching the search in its name ranks ahead of a connector matching only in its description.

Harness: [`qa/exploratory/mcp-connector-ranking/journey.mjs`](../../../qa/exploratory/mcp-connector-ranking/journey.mjs)
