# mcp-connector-empty-config-has-no-config-placeholders

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** An unconfigured connector has no config tokens, while a configured control lists its timeout token.  
**Who:** Workspace member  
**Given:** Synthetic connectors and two isolated workspace identities.  
**When:** Read the synthetic workspace through MCP and verify confirmation metrics and connector lists independently through Engine HTTP.  
**Read back through:** MCP and Engine HTTP  
**Status:** automated · suite `launcher-qa14482-mcp`

**Then (acceptance criteria):**

1. An unconfigured connector has no config tokens, while a configured control lists its timeout token.

Harness: [`qa/mcp/qa14482/journey.mjs`](../../../qa/mcp/qa14482/journey.mjs)
