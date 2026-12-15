# mcp-find-connector-explains-description-only-match

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A description-only connector match reports its description field and search term as the reason, while excluding an unrelated peer.  
**Who:** Integration operator  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Use MCP and independently reopen the integration through Engine HTTP.  
**Read back through:** MCP  
**Status:** automated · suite `launcher-mcp-connector-ranking`

**Then (acceptance criteria):**

1. A description-only connector match reports its description field and search term as the reason, while excluding an unrelated peer.

Harness: [`qa/exploratory/mcp-connector-ranking/journey.mjs`](../../../qa/exploratory/mcp-connector-ranking/journey.mjs)
