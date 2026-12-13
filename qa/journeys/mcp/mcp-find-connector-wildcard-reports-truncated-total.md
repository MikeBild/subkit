# mcp-find-connector-wildcard-reports-truncated-total

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** With a wildcard query and a limit of one, the tool reports the full filtered total and marks the response as truncated.  
**Who:** Integration operator  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Use MCP and independently reopen the integration through Engine HTTP.  
**Read back through:** MCP  
**Status:** automated · suite `launcher-mcp-connector-ranking`

**Then (acceptance criteria):**

1. With a wildcard query and a limit of one, the tool reports the full filtered total and marks the response as truncated.

Harness: [`qa/exploratory/mcp-connector-ranking/journey.mjs`](../../../qa/exploratory/mcp-connector-ranking/journey.mjs)
