# mcp-find-connector-folds-accented-display-name

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** An ASCII case-insensitive search finds the connector whose saved display name includes a diacritic.  
**Who:** Integration operator  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Use MCP and independently reopen the integration through Engine HTTP.  
**Read back through:** MCP  
**Status:** automated · suite `launcher-mcp-connector-ranking`

**Then (acceptance criteria):**

1. An ASCII case-insensitive search finds the connector whose saved display name includes a diacritic.

Harness: [`qa/exploratory/mcp-connector-ranking/journey.mjs`](../../../qa/exploratory/mcp-connector-ranking/journey.mjs)
